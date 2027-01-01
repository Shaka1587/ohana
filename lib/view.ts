/** Auswertungen für die Seiten: wer ist gemeint, wer kommt, was ist offen. Ohne React. */
import type { EventItem, Expense, Family, Group, Guest, Kind, Person } from "./model";
import { formatShort } from "./dates";
import { receiptSummary } from "./receipt";
import { openQuantity, runningSettlement } from "./split";

export const AUDIENCE_LABEL = { alle: "Alle", maenner: "Nur Männer", frauen: "Nur Frauen", erwachsene: "Nur Erwachsene", auswahl: "Eigene Auswahl" } as const;
export const KIND_LABEL = { mann: "Mann", frau: "Frau", kind: "Kind" } as const;

export function isInvited(g: Pick<Group, "eventPeople">, event: EventItem, person: Person): boolean {
  if (person.removed) return false;
  switch (event.audience) {
    case "alle":
      return true;
    case "maenner":
      return person.kind === "mann";
    case "frauen":
      return person.kind === "frau";
    case "erwachsene":
      return person.kind !== "kind";
    case "auswahl":
      return g.eventPeople.some((x) => x.eventId === event.id && x.personId === person.id);
  }
}

export function invited(g: Group, event: EventItem): Person[] {
  return g.persons.filter((p) => isInvited(g, event, p));
}

/** Betrifft mich: ich bin eingeladen, eines unserer Kinder ist es, oder ich habe das Event angelegt. */
export function concernsMe(g: Group, event: EventItem): boolean {
  if (event.createdBy === g.me.id) return true;
  return g.persons.some((p) => (p.id === g.me.id || (p.familyId === g.me.familyId && p.kind === "kind")) && isInvited(g, event, p));
}

export type Attendance = { coming: Person[]; declined: Person[]; waiting: Person[]; guests: Guest[] };

export function attendance(g: Group, event: EventItem): Attendance {
  const status = new Map(g.responses.filter((r) => r.eventId === event.id).map((r) => [r.personId, r.status]));
  const people = invited(g, event);
  return {
    coming: people.filter((p) => status.get(p.id) === "ja"),
    declined: people.filter((p) => status.get(p.id) === "nein"),
    waiting: people.filter((p) => !status.has(p.id)),
    guests: g.guests.filter((x) => x.eventId === event.id && !x.deletedAt),
  };
}

export type TaskView = { id: string; title: string; qty: number; taken: number; by: { person: Person; qty: number }[] };

/** Offenes zuerst. */
export function tasksOf(g: Group, eventId: string): TaskView[] {
  const persons = new Map(g.persons.map((p) => [p.id, p]));
  return g.tasks
    .filter((t) => t.eventId === eventId && !t.deletedAt)
    .map((t) => {
      const by = g.claims.filter((c) => c.taskId === t.id).flatMap((c) => {
        const person = persons.get(c.personId);
        return person ? [{ person, qty: c.qty }] : [];
      });
      return { id: t.id, title: t.title, qty: t.qty, by, taken: by.reduce((n, x) => n + x.qty, 0) };
    })
    .sort((a, b) => Number(a.taken >= a.qty) - Number(b.taken >= b.qty));
}

/** Offene Punkte in Worten, z. B. „2 × Karten“, „Salat“. */
export function openItems(g: Group, event: EventItem): string[] {
  const items = tasksOf(g, event.id)
    .filter((t) => t.taken < t.qty)
    .map((t) => (t.qty > 1 ? `${t.qty - t.taken} × ${t.title}` : t.title));
  for (const e of g.expenses) {
    if (e.eventId !== event.id || e.deletedAt) continue;
    const open = openQuantity(e, g.shares);
    if (open > 0) items.push(`${open} × ${e.title}`);
    if (e.mode === "rechnung" && receiptSummary(g, e).openPieces > 0) items.push(`Rechnung ${e.title} ankreuzen`);
  }
  return items;
}

export function optionsOf(g: Group, eventId: string) {
  return g.options
    .filter((o) => o.eventId === eventId)
    .map((o) => {
      const votes = g.votes.filter((v) => v.optionId === o.id);
      return {
        ...o,
        votes,
        yes: votes.filter((v) => v.vote === "ja").length,
        maybe: votes.filter((v) => v.vote === "vielleicht").length,
        no: votes.filter((v) => v.vote === "nein").length,
      };
    });
}

/** Wird noch über den Termin abgestimmt? */
export function isPolling(g: Group, event: EventItem): boolean {
  return event.day === null && g.options.some((o) => o.eventId === event.id);
}

export type Agenda = { mine: EventItem[]; others: EventItem[]; past: EventItem[] };

/** Startseite: erst Abstimmungen und Termine ohne Datum, dann nach Datum. Vergangenes ins Archiv. */
export function agenda(g: Group, today: string): Agenda {
  const live = g.events.filter((e) => !e.deletedAt);
  const key = (e: EventItem) => (e.day === null ? "0" : `1${e.day}${e.time ?? "00:00"}`);
  const upcoming = live.filter((e) => e.day === null || e.day >= today).sort((a, b) => key(a).localeCompare(key(b)));
  return {
    mine: upcoming.filter((e) => concernsMe(g, e)),
    others: upcoming.filter((e) => !concernsMe(g, e)),
    past: live.filter((e) => e.day !== null && e.day < today).sort((a, b) => key(b).localeCompare(key(a))),
  };
}

/** „Pit & Pia“: So heißt eine Familie ohne Nachnamen. */
export function firstNames(persons: Person[], familyId: string): string {
  const adults = persons.filter((p) => p.familyId === familyId && p.kind !== "kind" && !p.removed);
  return adults.map((p) => p.name).join(" & ") || "Ohne Namen";
}

export function familyName(g: Pick<Group, "families">, id: string): string {
  return g.families.find((f) => f.id === id)?.name ?? "?";
}

/** Vorname; gibt es ihn in mehreren Familien („Kind 1“), mit Familie in Klammern. */
export function personLabel(g: Pick<Group, "families" | "persons">, person: Person): string {
  const twin = g.persons.some((p) => p.id !== person.id && !p.removed && p.name === person.name);
  return twin ? `${person.name} (${familyName(g, person.familyId)})` : person.name;
}

/**
 * Wer hinter einer Familie steckt, mit Vornamen: „Pit & Pia“, beim Herrenabend nur „Pit“.
 * Es zählen die eingeladenen Erwachsenen; ist keiner eingeladen, alle Erwachsenen der Familie.
 */
export function familyPeople(g: Group, event: EventItem, familyId: string): string {
  const adults = g.persons.filter((p) => p.familyId === familyId && p.kind !== "kind" && !p.removed);
  const here = adults.filter((p) => isInvited(g, event, p));
  const people = here.length ? here : adults;
  if (people.length === 0) return familyName(g, familyId);
  return people.length === 1 ? personLabel(g, people[0]) : people.map((p) => p.name).join(" & ");
}

export type Candidate = { id: string; familyId: string; name: string; label: string; kind: Kind | "gast" };
export type ExpenseChoices = {
  /** Teilnehmende: stehen direkt im Formular. */
  shown: Candidate[];
  /** Eingeladen, aber ohne Zusage: eingeklappt, falls doch jemand dabei war. */
  more: Candidate[];
  chosenPeople: string[];
  chosenFamilies: string[];
};

/**
 * Wer bei einer Ausgabe zur Wahl steht. Neue Ausgabe: alle Teilnehmenden, alle angehakt; hat noch niemand zugesagt, alle Eingeladenen.
 * Beim Ändern gilt die gespeicherte Auswahl. Wer darin steckt, bleibt sichtbar, auch nach Absage oder als entfernter Gast:
 * Abwählen ist immer eine bewusste Entscheidung.
 */
export function expenseChoices(g: Group, event: EventItem, expense?: Expense): ExpenseChoices {
  const a = attendance(g, event);
  const saved = new Set(expense?.participants);
  const person = (p: Person): Candidate => ({ id: p.id, familyId: p.familyId, name: p.name, label: personLabel(g, p), kind: p.kind });
  const everyone: Candidate[] = [
    ...g.persons.filter((p) => saved.has(p.id) || isInvited(g, event, p)).map(person),
    ...g.guests
      .filter((x) => x.eventId === event.id && (!x.deletedAt || saved.has(x.id)))
      .map((x) => ({ id: x.id, familyId: x.familyId, name: x.name, label: `${x.name} (Gast)`, kind: "gast" as const })),
  ];
  const coming = new Set([...a.coming, ...a.guests].map((x) => x.id));
  if (coming.size === 0) for (const p of a.waiting) coming.add(p.id);
  const families = new Set(g.shares.filter((s) => s.expenseId === expense?.id).map((s) => s.familyId));
  return {
    shown: everyone.filter((c) => coming.has(c.id) || saved.has(c.id)),
    more: everyone.filter((c) => !coming.has(c.id) && !saved.has(c.id)),
    chosenPeople: expense?.mode === "person" ? [...saved] : [...coming],
    chosenFamilies: expense?.mode === "familie" ? [...families] : [...new Set(everyone.filter((c) => coming.has(c.id)).map((c) => c.familyId))],
  };
}

/** Wie may_manage in der Datenbank: wer eingetragen hat, die zahlende Familie, die Verwaltung. Nur für die Anzeige. */
export function mayManage(g: Pick<Group, "me">, expense: Expense): boolean {
  return expense.createdBy === g.me.id || expense.payerFamily === g.me.familyId || g.me.isAdmin;
}

/**
 * Für wen auf einer Rechnung angekreuzt werden kann: Familien mit Zusage, mit Kreuzen und die eigene; ohne Zusagen alle Eingeladenen.
 * Kommt aus einer Familie nur eine Person, steht nur ihr Name da.
 */
export function eaters(g: Group, event: EventItem, expense: Expense): { family: Family; label: string }[] {
  const a = attendance(g, event);
  const here = a.coming.length + a.guests.length > 0 ? [...a.coming, ...a.guests] : a.waiting;
  const items = new Set(g.items.filter((i) => i.expenseId === expense.id).map((i) => i.id));
  const ids = new Set([
    g.me.familyId,
    expense.payerFamily,
    ...here.map((x) => x.familyId),
    ...g.itemClaims.filter((c) => items.has(c.itemId)).map((c) => c.familyId),
  ]);
  return g.families
    .filter((f) => ids.has(f.id))
    .map((family) => {
      const members = here.filter((x) => x.familyId === family.id);
      return { family, label: members.length === 1 ? members[0].name : familyPeople(g, event, family.id) };
    });
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function comingLabel(a: Attendance): string {
  const n = a.coming.length + a.guests.length;
  const families = new Set([...a.coming.map((p) => p.familyId), ...a.guests.map((x) => x.familyId)]).size;
  return n === 0 ? "Noch keine Zusage" : `${count(families, "Familie", "Familien")} · ${count(n, "Person", "Personen")}`;
}

/** Text für „Stand teilen“ (WhatsApp). Enthält keine Beträge und keine Adresse. */
export function shareText(g: Group, event: EventItem, url: string): string {
  const a = attendance(g, event);
  const lines = [`🌺 ${event.title}`];
  if (event.day) lines.push(`Termin: ${formatShort(event.day, event.time)}${event.place ? `, ${event.place}` : ""}`);
  else if (isPolling(g, event)) {
    lines.push("Termin gesucht, bitte abstimmen:");
    for (const o of optionsOf(g, event.id)) lines.push(`• ${formatShort(o.day, o.time)}: ${o.yes} × ja`);
  } else lines.push("Termin: noch offen");
  const names = g.families
    .map((f) => ({ f, n: a.coming.filter((p) => p.familyId === f.id).length + a.guests.filter((x) => x.familyId === f.id).length }))
    .filter((x) => x.n > 0)
    .map((x) => `${x.f.name} (${x.n})`);
  if (names.length) lines.push(`Dabei: ${names.join(", ")}`);
  if (a.waiting.length) lines.push(`Antwort fehlt: ${a.waiting.map((p) => personLabel(g, p)).join(", ")}`);
  const open = openItems(g, event);
  if (open.length) lines.push(`Offen: ${open.join(", ")}`);
  lines.push(url);
  return lines.join("\n");
}

export type EventCosts = { total: number; own: number; inCashbox: boolean };

/** Kosten eines Events und was die eigene Familie davon gerade trägt; null ohne Ausgaben. inCashbox: Anteile stecken schon in der laufenden Abrechnung der Kasse. */
export function eventCosts(g: Group, event: EventItem): EventCosts | null {
  const expenses = new Map(g.expenses.filter((e) => e.eventId === event.id && !e.deletedAt).map((e) => [e.id, e]));
  if (expenses.size === 0) return null;
  const shares = g.shares.filter((s) => expenses.has(s.expenseId));
  const cashbox = runningSettlement(g, null)?.settlement.id;
  return {
    total: [...expenses.values()].reduce((n, e) => n + e.amount, 0),
    // Was noch niemand genommen oder angekreuzt hat, trägt die zahlende Familie.
    own: [...expenses.values()].reduce((n, e) => {
      const parts = shares.filter((s) => s.expenseId === e.id && (e.payerFamily === g.me.familyId ? s.familyId !== g.me.familyId : s.familyId === g.me.familyId));
      const cents = parts.reduce((sum, s) => sum + s.cents, 0);
      return n + (e.payerFamily === g.me.familyId ? e.amount - cents : cents);
    }, 0),
    inCashbox: shares.some((s) => s.settlementId !== null && s.settlementId === cashbox),
  };
}
