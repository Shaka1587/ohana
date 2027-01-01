/** Prüfung der Formulareingaben. Fehler sind InputError mit einem Satz für die Oberfläche. */
import { InputError } from "./errors";
import { isDay, isTime } from "./dates";
import { MAX_CENTS, parseEuro } from "./money";
import type { Audience, Group, Guest, Mode, Person, ReceiptItem } from "./model";
import { splitPerFamily, splitPerPerson, type FamilyCents } from "./split";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function id(form: FormData, name = "id"): string {
  const raw = form.get(name);
  if (typeof raw !== "string" || !UUID.test(raw)) throw new InputError("Das gibt es nicht mehr.");
  return raw;
}

export function ids(form: FormData, name: string): string[] {
  return [...new Set(form.getAll(name).filter((v): v is string => typeof v === "string" && UUID.test(v)))];
}

export function text(form: FormData, name: string, max: number, required?: string): string {
  const raw = form.get(name);
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "" && required) throw new InputError(required);
  if (value.length > max) throw new InputError(`Bitte höchstens ${max} Zeichen.`);
  return value;
}

export function choice<T extends string>(form: FormData, name: string, allowed: readonly T[]): T {
  const raw = form.get(name);
  const found = allowed.find((a) => a === raw);
  if (found === undefined) throw new InputError("Bitte triff eine Auswahl.");
  return found;
}

export function whole(form: FormData, name: string, min: number, max: number, label: string): number {
  const raw = form.get(name);
  const n = typeof raw === "string" && /^\d{1,4}$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!(n >= min && n <= max)) throw new InputError(`${label}: bitte eine Zahl von ${min} bis ${max}.`);
  return n;
}

export const MAX_OPTIONS = 10;

export type When =
  | { kind: "fest"; day: string; time: string | null }
  | { kind: "abstimmung"; options: { day: string; time: string | null }[] }
  | { kind: "offen" };

export type EventInput = {
  title: string;
  place: string;
  address: string;
  meeting: string;
  link: string;
  note: string;
  audience: Audience;
  separate: boolean;
  people: string[];
  when: When;
};

export function readEvent(form: FormData): EventInput {
  const audience = choice(form, "audience", ["alle", "maenner", "frauen", "erwachsene", "auswahl"] as const);
  const people = audience === "auswahl" ? ids(form, "people") : [];
  if (audience === "auswahl" && people.length === 0) throw new InputError("Bitte wähl mindestens eine Person aus.");
  let link = text(form, "link", 500);
  if (link !== "" && !/^https?:\/\//i.test(link)) link = `https://${link}`;
  if (link !== "" && !URL.canParse(link)) throw new InputError("Der Link sieht nicht richtig aus.");
  return {
    title: text(form, "title", 80, "Wie heißt das Event?"),
    place: text(form, "place", 120),
    address: text(form, "address", 200),
    meeting: text(form, "meeting", 200),
    link: link.replace(/^https?/i, (p) => p.toLowerCase()),
    note: text(form, "note", 2000),
    audience,
    separate: form.get("separate") === "on",
    people,
    when: readWhen(form),
  };
}

function readWhen(form: FormData): When {
  const kind = choice(form, "when", ["fest", "abstimmung", "offen"] as const);
  if (kind === "offen") return { kind };
  const time = (raw: unknown): string | null => {
    if (typeof raw !== "string" || raw === "") return null;
    if (!isTime(raw)) throw new InputError("Die Uhrzeit stimmt nicht.");
    return raw;
  };
  if (kind === "fest") {
    const day = form.get("day");
    if (!isDay(day)) throw new InputError("Bitte wähl ein Datum.");
    return { kind, day, time: time(form.get("time")) };
  }
  const times = form.getAll("optionTime");
  const options = form.getAll("optionDay").flatMap((day, i) => (isDay(day) ? [{ day, time: time(times[i]) }] : []));
  const unique = options.filter((o, i) => options.findIndex((x) => x.day === o.day && x.time === o.time) === i);
  if (unique.length < 2 || unique.length > MAX_OPTIONS) throw new InputError(`Bitte wähl 2 bis ${MAX_OPTIONS} verschiedene Terminvorschläge.`);
  return { kind, options: unique };
}

export type ExpenseInput = {
  title: string;
  mode: Exclude<Mode, "rechnung">;
  payer: string;
  amount: number;
  unit: number | null;
  qty: number | null;
  participants: string[];
  shares: FamilyCents[];
};

export function readExpense(form: FormData, g: Pick<Group, "families" | "persons">, guests: readonly Guest[]): ExpenseInput {
  const title = text(form, "title", 80, "Wofür war die Ausgabe?");
  const mode = choice(form, "mode", ["familie", "person", "menge"] as const);
  const payer = id(form, "payer");
  if (!g.families.some((f) => f.id === payer)) throw new InputError("Bitte wähl aus, wer bezahlt hat.");

  if (mode === "menge") {
    const qty = whole(form, "qty", 1, 999, "Anzahl");
    const unit = parseEuro(form.get("unit"));
    if (unit === null) throw new InputError("Bitte gib den Preis pro Stück an, zum Beispiel 35 oder 12,50.");
    if (unit * qty > MAX_CENTS) throw new InputError("Der Betrag ist zu hoch.");
    return { title, mode, payer, amount: unit * qty, unit, qty, participants: [], shares: [] };
  }

  const amount = parseEuro(form.get("amount"));
  if (amount === null) throw new InputError("Bitte gib den Betrag an, zum Beispiel 45 oder 45,90.");
  const base = { title, mode, payer, amount, unit: null, qty: null };
  if (mode === "familie") {
    const shares = splitPerFamily(amount, ids(form, "families"), g.families);
    if (shares.length === 0) throw new InputError("Bitte wähl mindestens eine Familie aus.");
    return { ...base, participants: [], shares };
  }
  const chosen = new Set(ids(form, "participants"));
  const people: { id: string; familyId: string; kind: Person["kind"] | "gast" }[] = [
    ...g.persons.filter((p) => chosen.has(p.id)),
    ...guests.filter((x) => chosen.has(x.id)).map((x) => ({ id: x.id, familyId: x.familyId, kind: "gast" as const })),
  ];
  const shares = splitPerPerson(amount, people, g.families);
  if (shares.length === 0) throw new InputError("Bitte wähl mindestens eine Person aus.");
  return { ...base, participants: people.map((p) => p.id), shares };
}

/** „Fischplatte für 3“ kommt gleich in drei Teilen, zwei „Grillplatten für 2“ in vier. Gilt nur für neue Posten, ändern geht beim Ankreuzen. */
export function unitsFor(title: string, qty: number): number {
  const n = Number(/(?:für|f\.)\s*(\d{1,2})(?![\d,.])(?!\s*(?:€|euro|cl|ml|l\b|g\b|kg))/i.exec(title)?.[1] ?? 1);
  return n >= 2 && n * qty <= 50 ? n * qty : qty;
}

export type ReceiptInput = { title: string; payer: string; amount: number; items: Omit<ReceiptItem, "expenseId">[] };
export const MAX_ITEMS = 100;

/** Rechnung mit Posten. Bekannte Posten bringen ihre ID mit, neue bekommen eine. Ganz leere Zeilen zählen nicht. */
export function readReceipt(form: FormData, g: Pick<Group, "families">): ReceiptInput {
  const title = text(form, "title", 80, "Wofür war die Ausgabe?");
  const payer = id(form, "payer");
  if (!g.families.some((f) => f.id === payer)) throw new InputError("Bitte wähl aus, wer bezahlt hat.");
  const column = (name: string) => form.getAll(name).map((v) => (typeof v === "string" ? v.trim() : ""));
  const [itemIds, titles, qtys, prices] = ["itemId", "itemTitle", "itemQty", "itemPrice"].map(column);
  const items = titles.flatMap((name, i) => {
    if (name === "" && !prices[i]) return [];
    const where = `Posten ${i + 1}${name ? ` (${name.slice(0, 40)})` : ""}`;
    if (name === "" || name.length > 80) throw new InputError(`${where}: bitte einen Namen mit höchstens 80 Zeichen.`);
    const qty = /^\d{1,3}$/.test(qtys[i] ?? "") ? Number(qtys[i]) : 0;
    if (qty < 1) throw new InputError(`${where}: bitte eine Anzahl von 1 bis 999.`);
    const cents = parseEuro(prices[i]);
    if (cents === null) throw new InputError(`${where}: bitte den Preis angeben, zum Beispiel 12,50.`);
    return [{ id: UUID.test(itemIds[i] ?? "") ? itemIds[i] : crypto.randomUUID(), title: name, qty, cents, units: unitsFor(name, qty) }];
  });
  if (items.length === 0) throw new InputError("Bitte trag mindestens einen Posten ein.");
  if (items.length > MAX_ITEMS) throw new InputError(`Bitte höchstens ${MAX_ITEMS} Posten.`);
  const amount = parseEuro(form.get("amount"));
  if (amount === null) throw new InputError("Bitte gib an, was insgesamt bezahlt wurde, zum Beispiel 145,90.");
  return { title, payer, amount, items };
}
