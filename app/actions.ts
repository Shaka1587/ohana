"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asUser, getAppDb, type Db, type Stmt } from "../lib/db";
import { getAuth, getSessionUserId } from "../lib/auth/server";
import { accountCreator } from "../lib/auth/admin";
import { LOGIN_PATH } from "../lib/auth/redirect";
import { normalizeEmail } from "../lib/auth/login-flow";
import { GENERIC_ERROR, InputError, errorLine, errorText } from "../lib/errors";
import { choice, id, ids, readEvent, readExpense, readReceipt, text, whole } from "../lib/forms";
import { formatShort } from "../lib/dates";
import { formatEuro } from "../lib/money";
import type { EventItem, Group } from "../lib/model";
import { MAX_PHOTO_BYTES, amountLabel, ReadError, readPhoto, type ReadReceipt } from "../lib/receipt";
import { openDebts, planPayments } from "../lib/split";
import { loadGroup, note } from "../lib/store";
import { familyName, isPolling, personLabel } from "../lib/view";

export type ActionResult = { ok: boolean; message?: string };
type Work = { db: Db; userId: string; g: Group; exec: (stmts: Stmt[]) => Promise<void> };

/**
 * Rahmen für alle Änderungen: Person aus der geprüften Sitzung, aktueller Stand, eine Transaktion, verständlicher Fehler.
 * Rechte prüft immer auch die Datenbank (RLS und Funktionen), nie nur dieser Code.
 */
async function run(name: string, work: (w: Work) => Promise<string | void>): Promise<ActionResult> {
  const userId = await getSessionUserId();
  if (userId === null) redirect(LOGIN_PATH);
  let target: string | void;
  try {
    const db = await getAppDb();
    const g = await loadGroup(db, userId);
    if (g === null) throw new Error("OHANA:KEIN_ZUGANG");
    target = await work({ db, userId, g, exec: async (stmts) => void (await asUser(db, userId, stmts)) });
  } catch (error) {
    const message = errorText(error);
    if (message === null) console.error(errorLine(name, error));
    // Jemand war schneller: gleich den neuen Stand zeigen, sonst träfe der nächste Versuch wieder auf den alten.
    if (/OHANA:(VERALTET|NICHT_GENUG)/.test(String((error as { message?: unknown })?.message))) revalidatePath("/", "layout");
    return { ok: false, message: message ?? GENERIC_ERROR };
  }
  revalidatePath("/", "layout");
  if (target) redirect(target);
  return { ok: true };
}

/**
 * Muss vor Änderungen an events stehen: Die Geldfunktionen sperren erst Geld, dann das Event.
 * Gleiche Reihenfolge überall, sonst könnten zwei Vorgänge aufeinander warten.
 */
const LOCK_MONEY: Stmt = { text: "select lock_money()" };

function eventOf(g: Group, eventId: string): EventItem {
  const event = g.events.find((e) => e.id === eventId && !e.deletedAt);
  if (!event) throw new Error("OHANA:WEG");
  return event;
}

export async function signOutAction(): Promise<void> {
  await getAuth().signOut();
  redirect(LOGIN_PATH);
}

// ------------------------------------------------------------ Events

export async function saveEventAction(form: FormData): Promise<ActionResult> {
  return run("event", async ({ g, exec }) => {
    const input = readEvent(form);
    const existing = form.get("id") ? eventOf(g, id(form)) : null;
    const eventId = existing?.id ?? randomUUID();
    const mayFix = !existing || existing.createdBy === g.me.id || g.me.isAdmin;
    if (existing && isPolling(g, existing) && input.when.kind !== "abstimmung" && !mayFix) {
      throw new InputError("Den Termin legt fest, wer das Event angelegt hat.");
    }
    const people = input.people.filter((p) => g.persons.some((x) => x.id === p && !x.removed));
    const fixed = input.when.kind === "fest" ? input.when : { day: null, time: null };
    const values = [input.title, fixed.day, fixed.time, input.place, input.address, input.meeting, input.link, input.note, input.audience, input.separate];
    const columns = ["title", "starts_on", "starts_at", "place", "address", "meeting", "link", "note", "audience", "separate"];
    const casts = ["text", "date", "time", "text", "text", "text", "text", "text", "text", "boolean"];
    const stmts: Stmt[] = [
      LOCK_MONEY,
      existing
        ? {
            text: `update events set ${columns.map((c, i) => `${c} = $${i + 2}::${casts[i]}`).join(", ")} where id = $1`,
            params: [eventId, ...values],
          }
        : {
            text: `insert into events (id, ${columns.join(", ")}) values ($1, ${casts.map((c, i) => `$${i + 2}::${c}`).join(", ")})`,
            params: [eventId, ...values],
          },
      { text: "delete from event_people where event_id = $1", params: [eventId] },
      ...people.map((p) => ({ text: "insert into event_people (event_id, person_id) values ($1, $2)", params: [eventId, p] })),
    ];
    if (input.when.kind === "abstimmung") {
      const wanted = input.when.options;
      for (const o of g.options.filter((x) => x.eventId === eventId)) {
        if (!wanted.some((w) => w.day === o.day && w.time === o.time)) stmts.push({ text: "delete from date_options where id = $1", params: [o.id] });
      }
      for (const w of wanted) {
        stmts.push({
          text: "insert into date_options (event_id, day, at) values ($1, $2::date, $3::time) on conflict do nothing",
          params: [eventId, w.day, w.time],
        });
      }
    } else if (input.when.kind === "offen") {
      stmts.push({ text: "delete from date_options where event_id = $1", params: [eventId] });
    }
    stmts.push(note(eventId, `${existing ? "hat das Event geändert" : "hat das Event angelegt"}: ${input.title}`));
    await exec(stmts);
    return `/termin/${eventId}`;
  });
}

export async function trashEventAction(form: FormData): Promise<ActionResult> {
  return run("event-loeschen", async ({ g, exec }) => {
    const event = eventOf(g, id(form));
    await exec([
      LOCK_MONEY,
      { text: "update events set deleted_at = now() where id = $1", params: [event.id] },
      note(event.id, `hat das Event gelöscht: ${event.title}`),
    ]);
    return "/";
  });
}

/** Wiederherstellen aus dem Papierkorb (30 Tage). */
export async function restoreAction(form: FormData): Promise<ActionResult> {
  return run("wiederherstellen", async ({ g, exec }) => {
    const kind = choice(form, "kind", ["event", "task", "guest", "expense"] as const);
    const itemId = id(form);
    const lists = { event: g.events, task: g.tasks, guest: g.guests, expense: g.expenses };
    const item = lists[kind].find((x) => x.id === itemId && x.deletedAt);
    if (!item) throw new Error("OHANA:WEG");
    const eventId = "eventId" in item ? item.eventId : item.id;
    if (kind !== "event") eventOf(g, eventId);
    const label = "title" in item ? item.title : item.name;
    const table = { event: "events", task: "tasks", guest: "guests" } as const;
    await exec([
      LOCK_MONEY,
      kind === "expense"
        ? { text: "select trash_expense($1, false)", params: [itemId] }
        : { text: `update ${table[kind]} set deleted_at = null where id = $1`, params: [itemId] },
      note(eventId, `hat wiederhergestellt: ${label}`),
    ]);
  });
}

// ------------------------------------------------------------ Dabei

export async function respondAction(form: FormData): Promise<ActionResult> {
  return run("antwort", async ({ g, exec }) => {
    const event = eventOf(g, id(form));
    const status = choice(form, "status", ["ja", "nein"] as const);
    const people = ids(form, "person").flatMap((p) => g.persons.find((x) => x.id === p) ?? []);
    if (people.length === 0) throw new Error("OHANA:WEG");
    await exec([
      ...people.map((p) => ({
        text: `insert into responses (event_id, person_id, status) values ($1, $2, $3)
          on conflict (event_id, person_id) do update set status = excluded.status`,
        params: [event.id, p.id, status],
      })),
      note(event.id, `${status === "ja" ? "sagt zu für" : "sagt ab für"} ${people.map((p) => personLabel(g, p)).join(", ")}`),
    ]);
  });
}

export async function addGuestAction(form: FormData): Promise<ActionResult> {
  return run("gast", async ({ g, exec }) => {
    const event = eventOf(g, id(form));
    const name = text(form, "name", 40, "Wie heißt der Gast?");
    await exec([
      { text: "insert into guests (event_id, family_id, name) values ($1, $2, $3)", params: [event.id, g.me.familyId, name] },
      note(event.id, `bringt einen Gast mit: ${name}`),
    ]);
  });
}

export async function removeGuestAction(form: FormData): Promise<ActionResult> {
  return run("gast-entfernen", async ({ g, exec }) => {
    const guest = g.guests.find((x) => x.id === id(form) && !x.deletedAt);
    if (!guest) throw new Error("OHANA:WEG");
    if (guest.familyId !== g.me.familyId && !g.me.isAdmin) throw new Error("OHANA:KEIN_RECHT");
    await exec([
      { text: "update guests set deleted_at = now() where id = $1", params: [guest.id] },
      note(guest.eventId, `hat den Gast entfernt: ${guest.name}`),
    ]);
  });
}

// ------------------------------------------------------------ Terminabstimmung

export async function voteAction(form: FormData): Promise<ActionResult> {
  return run("stimme", async ({ g, exec }) => {
    const option = g.options.find((o) => o.id === id(form));
    if (!option) throw new Error("OHANA:WEG");
    const vote = choice(form, "vote", ["ja", "vielleicht", "nein"] as const);
    await exec([
      {
        text: `insert into votes (option_id, person_id, vote) values ($1, $2, $3)
          on conflict (option_id, person_id) do update set vote = excluded.vote`,
        params: [option.id, g.me.id, vote],
      },
      note(option.eventId, `stimmt für ${formatShort(option.day, option.time)}: ${vote}`),
    ]);
  });
}

export async function fixDateAction(form: FormData): Promise<ActionResult> {
  return run("termin-festlegen", async ({ g, exec }) => {
    const option = g.options.find((o) => o.id === id(form));
    if (!option) throw new Error("OHANA:WEG");
    await exec([
      { text: "select fix_date($1)", params: [option.id] },
      note(option.eventId, `hat den Termin festgelegt: ${formatShort(option.day, option.time)}`),
    ]);
  });
}

// ------------------------------------------------------------ Aufgaben

export async function addTaskAction(form: FormData): Promise<ActionResult> {
  return run("aufgabe", async ({ g, exec }) => {
    const event = eventOf(g, id(form));
    const title = text(form, "title", 80, "Was wird gebraucht?");
    const qty = form.get("qty") ? whole(form, "qty", 1, 999, "Anzahl") : 1;
    await exec([
      { text: "insert into tasks (event_id, title, qty) values ($1, $2, $3)", params: [event.id, title, qty] },
      note(event.id, `hat eingetragen: ${qty > 1 ? `${qty} × ` : ""}${title}`),
    ]);
  });
}

export async function trashTaskAction(form: FormData): Promise<ActionResult> {
  return run("aufgabe-loeschen", async ({ g, exec }) => {
    const task = g.tasks.find((t) => t.id === id(form) && !t.deletedAt);
    if (!task) throw new Error("OHANA:WEG");
    await exec([
      { text: "update tasks set deleted_at = now() where id = $1", params: [task.id] },
      note(task.eventId, `hat gelöscht: ${task.title}`),
    ]);
  });
}

export async function claimTaskAction(form: FormData): Promise<ActionResult> {
  return run("aufgabe-uebernehmen", async ({ g, exec }) => {
    const task = g.tasks.find((t) => t.id === id(form) && !t.deletedAt);
    if (!task) throw new Error("OHANA:WEG");
    const n = whole(form, "n", 0, 999, "Anzahl");
    await exec([
      n === 0
        ? { text: "delete from task_claims where task_id = $1 and person_id = $2", params: [task.id, g.me.id] }
        : {
            text: `insert into task_claims (task_id, person_id, qty) values ($1, $2, $3)
              on conflict (task_id, person_id) do update set qty = excluded.qty`,
            params: [task.id, g.me.id, n],
          },
      note(task.eventId, n === 0 ? `übernimmt doch nicht: ${task.title}` : `übernimmt ${task.qty > 1 ? `${n} × ` : ""}${task.title}`),
    ]);
  });
}

// ------------------------------------------------------------ Kosten

export async function saveExpenseAction(form: FormData): Promise<ActionResult> {
  return run("ausgabe", async ({ g, exec }) => {
    const event = eventOf(g, id(form, "eventId"));
    const existing = form.get("id") ? g.expenses.find((e) => e.id === id(form) && !e.deletedAt) : null;
    if (existing === undefined) throw new Error("OHANA:WEG");
    const x = readExpense(form, g, g.guests.filter((u) => u.eventId === event.id && (!u.deletedAt || existing?.participants.includes(u.id))));
    const expenseId = existing?.id ?? randomUUID();
    const stmts: Stmt[] = [
      {
        text: "select save_expense($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid[], $11::uuid[], $12::bigint[])",
        params: [
          !existing, expenseId, event.id, x.title, x.mode, x.payer, x.amount, x.unit, x.qty,
          x.participants, x.shares.map((s) => s.familyId), x.shares.map((s) => s.cents),
        ],
      },
    ];
    if (x.mode === "menge" && !existing) {
      const own = form.get("own") ? whole(form, "own", 0, x.qty!, "Eigene Anzahl") : 0;
      if (own > 0) stmts.push({ text: "select set_quantity($1, $2, $3)", params: [expenseId, x.payer, own] });
    }
    stmts.push(note(event.id, `${existing ? "hat die Ausgabe geändert" : "hat eine Ausgabe eingetragen"}: ${x.title}, ${formatEuro(x.amount)}, bezahlt von ${familyName(g, x.payer)}`));
    await exec(stmts);
    return `/termin/${event.id}#kosten`;
  });
}

export type ReadResult = { ok: true; receipt: ReadReceipt } | { ok: false; message: string };

const READ_TEXT: Record<string, string> = {
  einrichtung: "Das Lesen ist noch nicht eingerichtet. Du kannst die Posten von Hand eintragen.",
  format: "Dieses Bild kann ich nicht lesen. Bitte nimm ein normales Foto.",
  unlesbar: "Auf dem Foto war keine Rechnung zu erkennen. Versuch es noch einmal mit mehr Licht und möglichst gerade.",
  zeit: "Das Lesen hat zu lange gedauert. Versuch es noch einmal.",
};

/** Liest ein Rechnungsfoto. Ändert nichts: Die Posten landen erst im Formular und werden dort geprüft. */
export async function readReceiptAction(form: FormData): Promise<ReadResult> {
  const userId = await getSessionUserId();
  if (userId === null) redirect(LOGIN_PATH);
  try {
    // Nur freigeschaltete Personen: Jedes Lesen kostet Guthaben.
    if ((await loadGroup(await getAppDb(), userId)) === null) throw new Error("OHANA:KEIN_ZUGANG");
    const photo = form.get("photo");
    if (!(photo instanceof Blob) || photo.size === 0) throw new InputError("Bitte wähl ein Foto aus.");
    if (photo.size > MAX_PHOTO_BYTES) throw new InputError("Das Foto ist zu groß.");
    const access = { base: process.env.N8N_BASE_URL, token: process.env.N8N_TOKEN };
    return { ok: true, receipt: await readPhoto(new Uint8Array(await photo.arrayBuffer()), access) };
  } catch (error) {
    if (error instanceof ReadError) {
      console.error(`[rechnung-lesen] fehlgeschlagen: grund=${error.reason}`);
      return { ok: false, message: READ_TEXT[error.reason] ?? "Das Lesen klappt gerade nicht. Du kannst die Posten von Hand eintragen." };
    }
    const message = errorText(error);
    if (message === null) console.error(errorLine("rechnung-lesen", error));
    return { ok: false, message: message ?? GENERIC_ERROR };
  }
}

export async function saveReceiptAction(form: FormData): Promise<ActionResult> {
  return run("rechnung", async ({ g, exec }) => {
    const event = eventOf(g, id(form, "eventId"));
    const existing = form.get("id") ? g.expenses.find((e) => e.id === id(form) && !e.deletedAt) : null;
    if (existing === undefined) throw new Error("OHANA:WEG");
    const x = readReceipt(form, g);
    const expenseId = existing?.id ?? randomUUID();
    await exec([
      {
        text: "select save_receipt($1, $2, $3, $4, $5, $6, $7::uuid[], $8::text[], $9::int[], $10::bigint[], $11::int[])",
        params: [
          !existing, expenseId, event.id, x.title, x.payer, x.amount,
          x.items.map((i) => i.id), x.items.map((i) => i.title), x.items.map((i) => i.qty), x.items.map((i) => i.cents), x.items.map((i) => i.units),
        ],
      },
      note(event.id, `${existing ? "hat die Rechnung geändert" : "hat eine Rechnung eingetragen"}: ${x.title}, ${formatEuro(x.amount)}, bezahlt von ${familyName(g, x.payer)}`),
    ]);
    return `/termin/${event.id}/ausgabe/${expenseId}/rechnung`;
  });
}

export async function claimItemAction(form: FormData): Promise<ActionResult> {
  return run("ankreuzen", async ({ g, exec }) => {
    const item = g.items.find((i) => i.id === id(form));
    const expense = item && g.expenses.find((e) => e.id === item.expenseId && !e.deletedAt);
    if (!item || !expense) throw new Error("OHANA:WEG");
    const family = id(form, "family");
    const n = whole(form, "n", 0, 999, "Anzahl");
    const units = whole(form, "units", 1, 999, "Teile");
    await exec([
      { text: "select claim_item($1, $2, $3, $4)", params: [item.id, family, n, units] },
      note(expense.eventId, `kreuzt an für ${familyName(g, family)}: ${amountLabel(n, { qty: item.qty, units })} × ${item.title}`),
    ]);
  });
}

/** Die ganze Zeile durch die Zahl der Leute teilen. Wer wie viel hatte, ändert sich dadurch nicht. */
export async function splitItemAction(form: FormData): Promise<ActionResult> {
  return run("teilen", async ({ g, exec }) => {
    const item = g.items.find((i) => i.id === id(form));
    const expense = item && g.expenses.find((e) => e.id === item.expenseId && !e.deletedAt);
    if (!item || !expense) throw new Error("OHANA:WEG");
    const units = whole(form, "units", 1, 999, "Teile");
    await exec([
      { text: "select split_item($1, $2)", params: [item.id, units] },
      note(expense.eventId, units === item.qty ? `teilt nicht mehr: ${item.title}` : `teilt durch ${units}: ${item.title}`),
    ]);
  });
}

export async function trashExpenseAction(form: FormData): Promise<ActionResult> {
  return run("ausgabe-loeschen", async ({ g, exec }) => {
    const expense = g.expenses.find((e) => e.id === id(form) && !e.deletedAt);
    if (!expense) throw new Error("OHANA:WEG");
    await exec([
      { text: "select trash_expense($1, true)", params: [expense.id] },
      note(expense.eventId, `hat die Ausgabe gelöscht: ${expense.title}`),
    ]);
    return `/termin/${expense.eventId}#kosten`;
  });
}

export async function setQuantityAction(form: FormData): Promise<ActionResult> {
  return run("menge", async ({ g, exec }) => {
    const expense = g.expenses.find((e) => e.id === id(form) && !e.deletedAt);
    if (!expense) throw new Error("OHANA:WEG");
    const n = whole(form, "n", 0, 999, "Anzahl");
    await exec([
      { text: "select set_quantity($1, $2, $3)", params: [expense.id, g.me.familyId, n] },
      note(expense.eventId, `nimmt ${n} × ${expense.title} für ${familyName(g, g.me.familyId)}`),
    ]);
  });
}

export async function markShareAction(form: FormData): Promise<ActionResult> {
  return run("abhaken", async ({ g, exec }) => {
    const share = g.shares.find((s) => s.id === id(form));
    const expense = share && g.expenses.find((e) => e.id === share.expenseId && !e.deletedAt);
    if (!share || !expense) throw new Error("OHANA:WEG");
    const paid = choice(form, "paid", ["ja", "nein"] as const) === "ja";
    await exec([
      { text: "select mark_share($1, $2)", params: [share.id, paid] },
      note(expense.eventId, `${paid ? "hat abgehakt" : "hat den Haken zurückgenommen"}: ${familyName(g, share.familyId)}, ${expense.title}, ${formatEuro(share.cents)}`),
    ]);
  });
}

// ------------------------------------------------------------ Abrechnung

function scopeOf(form: FormData, g: Group): string | null {
  return form.get("scope") ? eventOf(g, id(form, "scope")).id : null;
}

export async function startSettlementAction(form: FormData): Promise<ActionResult> {
  return run("abrechnung", async ({ g, exec }) => {
    const scope = scopeOf(form, g);
    const debts = openDebts(g, scope);
    const payments = planPayments(debts, g.families);
    await exec([
      {
        text: "select start_settlement($1, $2::uuid[], $3::uuid[], $4::uuid[], $5::bigint[])",
        params: [scope, debts.map((d) => d.shareId), payments.map((p) => p.from), payments.map((p) => p.to), payments.map((p) => p.cents)],
      },
      note(scope, scope ? "rechnet dieses Event ab" : "hat eine Abrechnung gestartet"),
    ]);
  });
}

export async function markTransferAction(form: FormData): Promise<ActionResult> {
  return run("eingang", async ({ g, exec }) => {
    const transfer = g.transfers.find((t) => t.id === id(form));
    const settlement = transfer && g.settlements.find((s) => s.id === transfer.settlementId);
    if (!transfer || !settlement) throw new Error("OHANA:WEG");
    const received = choice(form, "received", ["ja", "nein"] as const) === "ja";
    await exec([
      { text: "select mark_transfer($1, $2)", params: [transfer.id, received] },
      note(settlement.eventId, `${received ? "hat den Eingang abgehakt" : "hat den Haken zurückgenommen"}: ${familyName(g, transfer.from)} an ${familyName(g, transfer.to)}, ${formatEuro(transfer.cents)}`),
    ]);
  });
}

export async function cancelSettlementAction(form: FormData): Promise<ActionResult> {
  return run("abrechnung-abbrechen", async ({ g, exec }) => {
    const settlement = g.settlements.find((s) => s.id === id(form));
    if (!settlement) throw new Error("OHANA:WEG");
    await exec([
      { text: "select cancel_settlement($1)", params: [settlement.id] },
      note(settlement.eventId, "hat die Abrechnung abgebrochen"),
    ]);
  });
}

// ------------------------------------------------------------ Verwaltung

async function runAdmin(name: string, work: (w: Work) => Promise<string | void>): Promise<ActionResult> {
  return run(name, async (w) => {
    if (!w.g.me.isAdmin) throw new Error("OHANA:KEIN_RECHT");
    return work(w);
  });
}

/** Neue Familie: nur die Verwaltung. Nachname ändern: auch die Familie selbst, leer ist erlaubt. */
export async function saveFamilyAction(form: FormData): Promise<ActionResult> {
  if (form.get("id")) {
    return run("familie", ({ exec }) => exec([{ text: "select rename_family($1, $2)", params: [id(form), text(form, "name", 40)] }]));
  }
  return runAdmin("familie", async ({ g, exec }) => {
    const sort = Math.max(0, ...g.families.map((f) => f.sort)) + 1;
    return exec([{ text: "insert into families (name, sort) values ($1, $2)", params: [text(form, "name", 40, "Wie heißt die Familie?"), sort] }]);
  });
}

/** Person anlegen oder ändern: die eigene Familie, die Verwaltung bei allen. Kinder gehen auch ohne Namen. */
export async function savePersonAction(form: FormData): Promise<ActionResult> {
  return run("person", async ({ g, exec }) => {
    const kind = choice(form, "kind", ["mann", "frau", "kind"] as const);
    const name = text(form, "name", 40, kind === "kind" ? undefined : "Wie heißt die Person?");
    const person = form.get("id") ? g.persons.find((p) => p.id === id(form)) : null;
    if (person === undefined) throw new Error("OHANA:WEG");
    if (kind === "kind" && person?.hasLogin) throw new InputError("Wer einen Zugang hat, kann kein Kind sein.");
    const family = person ? person.familyId : id(form, "familyId");
    return exec([{ text: "select save_member($1, $2, $3, $4)", params: [person?.id ?? null, family, name, kind] }]);
  });
}

/** Erwachsene per Mailadresse freischalten. Die Adresse liegt nur bei Neon Auth, nicht in unseren Tabellen. */
export async function grantAccessAction(form: FormData): Promise<ActionResult> {
  return runAdmin("freischalten", async ({ g, exec }) => {
    const person = g.persons.find((p) => p.id === id(form) && !p.removed);
    if (!person || person.kind === "kind") throw new Error("OHANA:WEG");
    const email = normalizeEmail(form.get("email"));
    if (email === null) throw new InputError("Bitte gib eine gültige Mailadresse ein.");
    const account = await accountCreator(getAuth())(email, person.name);
    if (!("userId" in account)) {
      console.error(`[freischalten] fehlgeschlagen: code=${/^[A-Z0-9_]{1,64}$/.test(account.code) ? account.code : "UNERWARTET"}`);
      throw new InputError("Der Zugang konnte nicht angelegt werden. Bitte versuch es später noch einmal.");
    }
    try {
      await exec([{ text: "update persons set user_id = $2, active = true where id = $1", params: [person.id, account.userId] }]);
    } catch (error) {
      if ((error as { code?: unknown }).code === "23505") throw new InputError("Diese Adresse gehört schon zu jemand anderem.");
      throw error;
    }
  });
}

export async function setAccessAction(form: FormData): Promise<ActionResult> {
  return runAdmin("zugang", async ({ exec }) => {
    const active = choice(form, "active", ["ja", "nein"] as const) === "ja";
    await exec([{ text: "update persons set active = $2 where id = $1", params: [id(form), active] }]);
  });
}

export async function setRemovedAction(form: FormData): Promise<ActionResult> {
  return run("entfernen", async ({ exec }) => {
    const removed = choice(form, "removed", ["ja", "nein"] as const) === "ja";
    await exec([{ text: "select set_member_removed($1, $2)", params: [id(form), removed] }]);
  });
}
