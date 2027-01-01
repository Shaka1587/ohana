/**
 * Aufteilen und Ausgleichen (Auftrag 001, „Kosten und Saldo“). Reine Rechenlogik in ganzen Cent.
 * Verbindliche Referenzwerte R1–R7: tests/reference.test.ts.
 */
import type { EventItem, Expense, Family, Group, Kind, Settlement, Share, Transfer } from "./model";

export type FamilyCents = { familyId: string; cents: number };

/**
 * Teilt einen Betrag nach Gewichten auf Familien auf. Abgerundet wird auf ganze Cent;
 * übrige Cent gehen einzeln an die Beteiligten in der Reihenfolge der Familienliste.
 */
export function splitByWeight(amount: number, weights: ReadonlyMap<string, number>, families: readonly Family[]): FamilyCents[] {
  const involved = families.filter((f) => (weights.get(f.id) ?? 0) > 0);
  const total = involved.reduce((sum, f) => sum + weights.get(f.id)!, 0);
  if (total === 0) return [];
  const shares = involved.map((f) => ({ familyId: f.id, cents: Math.floor((amount * weights.get(f.id)!) / total) }));
  let rest = amount - shares.reduce((sum, s) => sum + s.cents, 0);
  for (const share of shares) {
    if (rest === 0) break;
    share.cents += 1;
    rest -= 1;
  }
  return shares;
}

export function splitPerFamily(amount: number, familyIds: readonly string[], families: readonly Family[]): FamilyCents[] {
  return splitByWeight(amount, new Map(familyIds.map((id) => [id, 1])), families);
}

/** Erwachsene und Gäste zählen 1, Kinder 0,5 (gerechnet als 2 und 1). */
export function splitPerPerson(
  amount: number,
  people: readonly { familyId: string; kind: Kind | "gast" }[],
  families: readonly Family[],
): FamilyCents[] {
  const weights = new Map<string, number>();
  for (const p of people) weights.set(p.familyId, (weights.get(p.familyId) ?? 0) + (p.kind === "kind" ? 1 : 2));
  return splitByWeight(amount, weights, families);
}

/** Ein offener Anteil: eine Familie schuldet der zahlenden Familie Geld. */
export type Debt = { shareId: string; expenseId: string; eventId: string; from: string; to: string; cents: number };

type Books = Pick<Group, "events" | "expenses" | "shares">;

/** Offene Anteile, die weder abgehakt sind noch in einer Abrechnung stecken. scope = null: laufender Saldo, sonst ein einzelnes Event. */
export function openDebts(books: Books, scope: string | null): Debt[] {
  const events = new Map(books.events.map((e) => [e.id, e]));
  const expenses = new Map(books.expenses.map((e) => [e.id, e]));
  return books.shares.flatMap((s) => {
    const expense = expenses.get(s.expenseId);
    const event = expense && events.get(expense.eventId);
    if (!expense || !event || expense.deletedAt || event.deletedAt) return [];
    if (s.paid || s.settlementId || s.familyId === expense.payerFamily) return [];
    if (!inScope(event, scope)) return [];
    return [{ shareId: s.id, expenseId: expense.id, eventId: event.id, from: s.familyId, to: expense.payerFamily, cents: s.cents }];
  });
}

function inScope(event: EventItem, scope: string | null): boolean {
  return scope === null ? !event.separate : event.id === scope;
}

/** Die laufende Abrechnung eines Bereichs, falls noch Zahlungen fehlen. */
export function runningSettlement(
  g: Pick<Group, "settlements" | "transfers">,
  scope: string | null,
): { settlement: Settlement; transfers: Transfer[] } | null {
  for (const settlement of g.settlements) {
    if (settlement.cancelled || settlement.eventId !== scope) continue;
    const transfers = g.transfers.filter((t) => t.settlementId === settlement.id);
    if (transfers.some((t) => !t.received)) return { settlement, transfers };
  }
  return null;
}

/** Die jüngste fertige Abrechnung, damit sich ein versehentlicher letzter Haken zurücknehmen lässt. */
export function lastSettlement(
  g: Pick<Group, "settlements" | "transfers">,
  scope: string | null,
): { settlement: Settlement; transfers: Transfer[] } | null {
  // g.settlements ist nach Datum sortiert, die jüngste zuerst.
  for (const settlement of g.settlements) {
    if (settlement.cancelled || settlement.eventId !== scope) continue;
    const transfers = g.transfers.filter((t) => t.settlementId === settlement.id);
    if (transfers.length > 0) return { settlement, transfers };
  }
  return null;
}

/**
 * Saldo je Familie: offene Anteile plus noch nicht eingegangene Zahlungen. Positiv = bekommt Geld. Summe ist immer 0.
 * Im laufenden Saldo zählen auch Zahlungen aus der Abrechnung einzelner Events mit: Geld ist erst weg, wenn es angekommen ist.
 */
export function balances(g: Books & Pick<Group, "families" | "settlements" | "transfers">, scope: string | null): Map<string, number> {
  const result = new Map(g.families.map((f) => [f.id, 0]));
  const book = (from: string, to: string, cents: number) => {
    result.set(from, (result.get(from) ?? 0) - cents);
    result.set(to, (result.get(to) ?? 0) + cents);
  };
  for (const d of openDebts(g, scope)) book(d.from, d.to, d.cents);
  const running = new Set(g.events.filter((e) => !e.separate).map((e) => e.id));
  const counts = (s: Settlement) => s.eventId === scope || (scope === null && s.eventId !== null && running.has(s.eventId));
  const ids = new Set(g.settlements.filter((s) => !s.cancelled && counts(s)).map((s) => s.id));
  for (const t of g.transfers) if (ids.has(t.settlementId) && !t.received) book(t.from, t.to, t.cents);
  return result;
}

export type Payment = { from: string; to: string; cents: number };

/** Verrechnet offene Anteile zu wenigen Zahlungen, höchstens eine weniger als beteiligte Familien. */
export function planPayments(debts: readonly Debt[], families: readonly Family[]): Payment[] {
  const net = new Map(families.map((f) => [f.id, 0]));
  for (const d of debts) {
    net.set(d.from, (net.get(d.from) ?? 0) - d.cents);
    net.set(d.to, (net.get(d.to) ?? 0) + d.cents);
  }
  // Größter Betrag zuerst; bei Gleichstand entscheidet die Reihenfolge der Familienliste (sort ist stabil).
  const debtors = [...net].filter(([, c]) => c < 0).map(([id, c]) => ({ id, open: -c })).sort((a, b) => b.open - a.open);
  const creditors = [...net].filter(([, c]) => c > 0).map(([id, c]) => ({ id, open: c })).sort((a, b) => b.open - a.open);
  const payments: Payment[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const cents = Math.min(debtors[d].open, creditors[c].open);
    payments.push({ from: debtors[d].id, to: creditors[c].id, cents });
    debtors[d].open -= cents;
    creditors[c].open -= cents;
    if (debtors[d].open === 0) d += 1;
    if (creditors[c].open === 0) c += 1;
  }
  return payments;
}

export type ShareState = "offen" | "bezahlt" | "abrechnung";

/** Stand eines Anteils für die Anzeige. In einer fertigen Abrechnung gilt er als bezahlt. */
export function shareState(share: Share, transfers: readonly Transfer[]): ShareState {
  if (share.paid) return "bezahlt";
  if (!share.settlementId) return "offen";
  return transfers.some((t) => t.settlementId === share.settlementId && !t.received) ? "abrechnung" : "bezahlt";
}

/** Bei „nach Menge“: wie viele Stück noch niemand genommen hat. */
export function openQuantity(expense: Expense, shares: readonly Share[]): number {
  if (expense.mode !== "menge" || expense.qty === null) return 0;
  return expense.qty - shares.filter((s) => s.expenseId === expense.id).reduce((sum, s) => sum + (s.qty ?? 0), 0);
}
