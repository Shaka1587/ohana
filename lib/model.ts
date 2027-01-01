/** Datenbild der Gruppe, wie es lib/store.ts lädt. Datum „YYYY-MM-DD“, Uhrzeit „HH:MM“. */

export type Kind = "mann" | "frau" | "kind";
export type Audience = "alle" | "maenner" | "frauen" | "erwachsene" | "auswahl";
export type Vote = "ja" | "vielleicht" | "nein";
export type Mode = "familie" | "person" | "menge" | "rechnung";

/** name steht überall in der App: der Nachname oder, wenn die Familie keinen möchte, die Vornamen. surname ist nur die Eingabe. */
export type Family = { id: string; name: string; surname: string; sort: number };
export type Person = {
  id: string;
  familyId: string;
  name: string;
  kind: Kind;
  hasLogin: boolean;
  isAdmin: boolean;
  active: boolean;
  removed: boolean;
};
export type EventItem = {
  id: string;
  title: string;
  day: string | null;
  time: string | null;
  place: string;
  address: string;
  meeting: string;
  link: string;
  note: string;
  audience: Audience;
  separate: boolean;
  createdBy: string;
  deletedAt: string | null;
};
export type EventPerson = { eventId: string; personId: string };
export type ResponseRow = { eventId: string; personId: string; status: "ja" | "nein" };
export type Guest = { id: string; eventId: string; familyId: string; name: string; deletedAt: string | null };
export type DateOption = { id: string; eventId: string; day: string; time: string | null };
export type VoteRow = { optionId: string; personId: string; vote: Vote };
export type Task = { id: string; eventId: string; title: string; qty: number; deletedAt: string | null };
export type TaskClaim = { taskId: string; personId: string; qty: number };
export type Expense = {
  id: string;
  eventId: string;
  title: string;
  mode: Mode;
  payerFamily: string;
  amount: number;
  unit: number | null;
  qty: number | null;
  participants: string[];
  createdBy: string;
  deletedAt: string | null;
};
export type Share = {
  id: string;
  expenseId: string;
  familyId: string;
  qty: number | null;
  cents: number;
  paid: boolean;
  settlementId: string | null;
};
/** Zeile einer Rechnung. cents ist der Preis der ganzen Zeile, units die gleichen Teile, in die sie zerfällt: ungeteilt die Stückzahl, sonst die Zahl der Leute. Kreuze zählen in Teilen. */
export type ReceiptItem = { id: string; expenseId: string; title: string; qty: number; cents: number; units: number };
export type ReceiptClaim = { itemId: string; familyId: string; qty: number };
export type Settlement = { id: string; eventId: string | null; createdBy: string; day: string; cancelled: boolean };
export type Transfer = { id: string; settlementId: string; from: string; to: string; cents: number; received: boolean };
export type Activity = { id: number; at: string; personId: string; eventId: string | null; text: string };

export type Group = {
  me: Person;
  families: Family[];
  persons: Person[];
  events: EventItem[];
  eventPeople: EventPerson[];
  responses: ResponseRow[];
  guests: Guest[];
  options: DateOption[];
  votes: VoteRow[];
  tasks: Task[];
  claims: TaskClaim[];
  expenses: Expense[];
  shares: Share[];
  items: ReceiptItem[];
  itemClaims: ReceiptClaim[];
  settlements: Settlement[];
  transfers: Transfer[];
};
