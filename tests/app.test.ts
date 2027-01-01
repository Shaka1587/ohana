/**
 * Abnahme gegen echtes Postgres (PGlite) über die echten Server-Aktionen: nur Sitzung, Next und Neon-Verbindung sind ersetzt.
 * Referenzwerte R1–R7 aus docs/auftraege/001.md sind verbindlich.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../lib/db";
import { F, P, createTestDb, form, group } from "./helpers";

const session = vi.hoisted(() => ({ user: null as string | null, db: null as unknown, admin: null as unknown }));
class Redirect extends Error {
  constructor(readonly to: string) {
    super(`→ ${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("../lib/auth/server", () => ({
  getSessionUserId: async () => session.user,
  getAuth: () => ({ admin: session.admin }),
}));
vi.mock("../lib/db", async (original) => ({ ...(await original<typeof import("../lib/db")>()), getAppDb: async () => session.db }));

import * as A from "../app/actions";
import { asUser } from "../lib/db";
import { ERROR_TEXT } from "../lib/errors";
import { balances, lastSettlement, openDebts, planPayments, runningSettlement } from "../lib/split";
import { loadActivity, loadGroup } from "../lib/store";
import { agenda, attendance, eventCosts, expenseChoices, familyPeople, openItems, shareText } from "../lib/view";

let db: Db;
let owner: PGlite;

beforeEach(async () => {
  ({ db, owner } = await createTestDb());
  session.db = db;
});

type Action = (f: FormData) => Promise<A.ActionResult>;
/** Führt eine Aktion als Person aus. Weiterleitung gilt als Erfolg und liefert das Ziel. */
async function as(user: string, action: Action, values: Record<string, string | string[]>): Promise<string> {
  session.user = `test-${user}`;
  try {
    const r = await action(form(values));
    if (!r.ok) throw new Error(r.message);
    return "";
  } catch (e) {
    if (e instanceof Redirect) return e.to;
    throw e;
  }
}
const EVENT = { title: "Sitzung", when: "fest", day: "2027-01-16", time: "19:11", audience: "alle" };
async function newEvent(user = "wim", values: Record<string, string | string[]> = {}): Promise<string> {
  return (await as(user, A.saveEventAction, { ...EVENT, ...values })).replace("/termin/", "");
}
async function expense(user: string, eventId: string, values: Record<string, string | string[]>): Promise<string> {
  await as(user, A.saveExpenseAction, { eventId, title: "Ausgabe", ...values });
  return (await group(db, "test-wim")).expenses.at(-1)!.id;
}
const saldo = async (scope: string | null = null) => {
  const b = balances(await group(db, "test-wim"), scope);
  return { welle: b.get(F.welle), palme: b.get(F.palme), koralle: b.get(F.koralle), duene: b.get(F.duene) };
};
const sharesOf = async (id: string) =>
  Object.fromEntries((await group(db, "test-wim")).shares.filter((s) => s.expenseId === id).map((s) => [s.familyId, s.cents]));
const shareId = async (expenseId: string, familyId: string) =>
  (await group(db, "test-wim")).shares.find((s) => s.expenseId === expenseId && s.familyId === familyId)!.id;

async function referenceCases() {
  const event = await newEvent();
  const r1 = await expense("wim", event, { mode: "familie", payer: F.welle, amount: "100", families: [F.koralle, F.welle, F.palme] });
  const r2 = await expense("pia", event, {
    mode: "person", payer: F.palme, amount: "120,00",
    participants: [P.wim, P.wanda, P.willi, P.wilma, P.pit, P.pia, P.pelle, P.kai, P.kira],
  });
  const r3 = await expense("kai", event, { mode: "menge", payer: F.koralle, qty: "10", unit: "35", own: "2", title: "Karten" });
  await as("wanda", A.setQuantityAction, { id: r3, n: "2" });
  await as("pit", A.setQuantityAction, { id: r3, n: "4" });
  const men = await newEvent("pit", { title: "Männerabend", audience: "maenner" });
  const r4 = await expense("pit", men, { mode: "person", payer: F.palme, amount: "90", participants: [P.wim, P.pit, P.dirk] });
  return { event, men, r1, r2, r3, r4 };
}

describe("Referenzwerte", () => {
  it("R1 bis R4: Anteile und laufender Saldo", async () => {
    const { event, r1, r2, r3, r4 } = await referenceCases();
    expect(await sharesOf(r1)).toEqual({ [F.welle]: 3334, [F.palme]: 3333, [F.koralle]: 3333 });
    expect(await sharesOf(r2)).toEqual({ [F.welle]: 4800, [F.palme]: 4000, [F.koralle]: 3200 });
    expect(await sharesOf(r3)).toEqual({ [F.welle]: 7000, [F.palme]: 14000, [F.koralle]: 7000 });
    expect(await sharesOf(r4)).toEqual({ [F.welle]: 3000, [F.palme]: 3000, [F.duene]: 3000 });
    expect(await saldo()).toEqual({ welle: -8134, palme: -3333, koralle: 14467, duene: -3000 });
    const g = await group(db, "test-wim");
    expect(openItems(g, g.events.find((e) => e.id === event)!)).toEqual(["2 × Karten"]);
    expect(planPayments(openDebts(g, null), g.families)).toEqual([
      { from: F.welle, to: F.koralle, cents: 8134 },
      { from: F.palme, to: F.koralle, cents: 3333 },
      { from: F.duene, to: F.koralle, cents: 3000 },
    ]);
  });

  it("R5: getrennt abgerechnetes Event zählt nicht in den laufenden Saldo", async () => {
    await referenceCases();
    const holiday = await newEvent("dora", { title: "Urlaub", separate: "on" });
    await expense("dora", holiday, { mode: "familie", payer: F.duene, amount: "200", families: [F.welle, F.duene] });
    expect(await saldo()).toEqual({ welle: -8134, palme: -3333, koralle: 14467, duene: -3000 });
    expect(await saldo(holiday)).toEqual({ welle: -10000, palme: 0, koralle: 0, duene: 10000 });
    await as("wim", A.startSettlementAction, { scope: holiday });
    expect(await saldo()).toEqual({ welle: -8134, palme: -3333, koralle: 14467, duene: -3000 });
  });

  it("R6 und R7: einzeln abhaken, dann abrechnen bis alle Salden 0 sind", async () => {
    const { r1, r3 } = await referenceCases();
    await as("wim", A.markShareAction, { id: await shareId(r1, F.palme), paid: "ja" });
    expect(await saldo()).toEqual({ welle: -11467, palme: 0, koralle: 14467, duene: -3000 });

    await as("dora", A.startSettlementAction, {});
    const transfers = runningSettlement(await group(db, "test-wim"), null)!.transfers;
    expect(transfers.map(({ from, to, cents }) => ({ from, to, cents }))).toEqual([
      { from: F.welle, to: F.koralle, cents: 11467 },
      { from: F.duene, to: F.koralle, cents: 3000 },
    ]);
    // Neue Ausgaben kommen in die nächste Abrechnung: offene Karten nimmt Düne erst jetzt.
    await as("kira", A.markTransferAction, { id: transfers[0].id, received: "ja" });
    expect(await saldo()).toEqual({ welle: 0, palme: 0, koralle: 3000, duene: -3000 });
    await as("kai", A.markTransferAction, { id: transfers[1].id, received: "ja" });
    expect(await saldo()).toEqual({ welle: 0, palme: 0, koralle: 0, duene: 0 });
    // Der letzte Haken lässt sich noch zurücknehmen.
    expect(lastSettlement(await group(db, "test-wim"), null)?.transfers).toHaveLength(2);
    await as("kai", A.markTransferAction, { id: transfers[1].id, received: "nein" });
    expect(await saldo()).toEqual({ welle: 0, palme: 0, koralle: 3000, duene: -3000 });
    await as("kai", A.markTransferAction, { id: transfers[1].id, received: "ja" });
    await as("dirk", A.setQuantityAction, { id: r3, n: "2" });
    expect(await saldo()).toEqual({ welle: 0, palme: 0, koralle: 7000, duene: -7000 });
  });
});

describe("Zugang", () => {
  const TABLES = ["families", "persons", "events", "event_people", "responses", "guests", "date_options", "votes", "tasks",
    "task_claims", "settlements", "transfers", "expenses", "shares", "receipt_items", "receipt_claims", "activity"];

  it("ohne Sitzung führt jede Aktion zum Login", async () => {
    const event = await newEvent();
    for (const [name, action] of Object.entries(A)) {
      if (name === "signOutAction") continue;
      session.user = null;
      await expect((action as Action)(form({ id: event })), name).rejects.toMatchObject({ to: "/login" });
    }
  });

  it("fremde und gesperrte Konten sehen keine einzige Zeile und dürfen nichts schreiben", async () => {
    await referenceCases();
    await as("wim", A.setAccessAction, { id: P.pia, active: "nein" });
    for (const user of ["fremd", "test-pia"]) {
      expect(await loadGroup(db, user)).toBeNull();
      for (const table of TABLES) {
        const column = table === "persons" ? "id" : "*";
        const [[row]] = await asUser(db, user, [{ text: `select count(${column})::int as n from ${table}` }]);
        expect(row.n, table).toBe(0);
      }
      await expect(asUser(db, user, [{ text: "insert into tasks (event_id, title) select gen_random_uuid(), 'x'" }])).rejects.toThrow();
      await expect(asUser(db, user, [{ text: "select start_settlement(null, '{}', '{}', '{}', '{}')" }])).rejects.toThrow("KEIN_ZUGANG");
      await expect(asUser(db, user, [{ text: "select cleanup()" }])).rejects.toThrow("KEIN_ZUGANG");
    }
    await expect(as("pia", A.saveEventAction, EVENT)).rejects.toThrow(ERROR_TEXT.KEIN_ZUGANG);
    await as("wim", A.setAccessAction, { id: P.pia, active: "ja" });
    expect(await loadGroup(db, "test-pia")).not.toBeNull();
  });

  it("jede Tabelle hat erzwungene RLS, und app_user umgeht sie nicht", async () => {
    const { rows } = await owner.query<{ relname: string; ok: boolean }>(
      "select relname, relrowsecurity and relforcerowsecurity as ok from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'",
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.ok)).toBe(true);
  });

  it("Geldtabellen lassen sich nicht direkt schreiben, Konten-IDs nicht lesen, Verwaltung nicht erschleichen", async () => {
    await referenceCases();
    for (const sql of [
      "update shares set paid_at = now()",
      "update expenses set amount_cents = 1",
      "delete from expenses",
      "update receipt_items set cents = 1",
      "delete from receipt_claims",
      "select refresh_receipt_share(gen_random_uuid(), gen_random_uuid())",
      "insert into settlements (created_by) select app_person()",
      "update transfers set received_at = now()",
      "select user_id from persons",
      "update persons set is_admin = true",
    ]) {
      await expect(asUser(db, "test-pit", [{ text: sql }]), sql).rejects.toMatchObject({ code: "42501" });
    }
    await asUser(db, "test-pit", [{ text: "update persons set name = 'x'" }]);
    expect((await group(db, "test-pit")).persons.some((p) => p.name === "x")).toBe(false);
  });

  it("Verwaltung nur für David: andere scheitern, er selbst kann sich nicht aussperren", async () => {
    for (const [action, values] of [
      [A.saveFamilyAction, { name: "Neu" }],
      [A.saveFamilyAction, { id: F.welle, name: "Neu" }],
      [A.savePersonAction, { familyId: F.welle, name: "Neu", kind: "mann" }],
      [A.savePersonAction, { id: P.willi, name: "Neu", kind: "kind" }],
      [A.setAccessAction, { id: P.wim, active: "nein" }],
      [A.setAccessAction, { id: P.pia, active: "nein" }],
      [A.setRemovedAction, { id: P.wim, removed: "ja" }],
      [A.setRemovedAction, { id: P.willi, removed: "ja" }],
      [A.setRemovedAction, { id: P.pia, removed: "ja" }],
      [A.grantAccessAction, { id: P.pit, email: "a@example.com" }],
    ] as [Action, Record<string, string>][]) {
      await expect(as("pit", action, values)).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    }
    await expect(as("wim", A.setAccessAction, { id: P.wim, active: "nein" })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await expect(as("wim", A.setRemovedAction, { id: P.wim, removed: "ja" })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
  });

  it("die eigene Familie pflegt jeder selbst: Nachname freiwillig, Kinder auch ohne Namen", async () => {
    const kids = async () => (await group(db, "test-pit")).persons.filter((p) => p.familyId === F.palme && p.kind === "kind" && !p.removed).map((p) => p.name);
    const family = async () => (await group(db, "test-wim")).families.find((f) => f.id === F.palme)!;

    await as("pit", A.saveFamilyAction, { id: F.palme, name: " " });
    expect(await family()).toMatchObject({ surname: "", name: "Pia & Pit" });
    await as("pia", A.saveFamilyAction, { id: F.palme, name: "Palmen" });
    expect(await family()).toMatchObject({ surname: "Palmen", name: "Palmen" });

    await as("pit", A.savePersonAction, { id: P.pelle, name: "", kind: "kind" });
    await as("pit", A.savePersonAction, { familyId: F.palme, name: "", kind: "kind" });
    expect(await kids()).toEqual(["Kind 1", "Kind 2"]);
    // Noch einmal leer gespeichert behält die Nummer, eine frei gewordene wird wieder vergeben.
    await as("pit", A.savePersonAction, { id: P.pelle, name: "", kind: "kind" });
    expect(await kids()).toEqual(["Kind 1", "Kind 2"]);
    await as("pit", A.setRemovedAction, { id: P.pelle, removed: "ja" });
    await as("pit", A.savePersonAction, { familyId: F.palme, name: "", kind: "kind" });
    expect(await kids()).toEqual(["Kind 1", "Kind 2"]);
    await as("pia", A.setRemovedAction, { id: P.pelle, removed: "nein" });
    await as("pia", A.savePersonAction, { id: P.pelle, name: "Pelle", kind: "kind" });
    expect(await kids()).toContain("Pelle");

    await expect(as("pit", A.savePersonAction, { familyId: F.palme, name: "", kind: "mann" })).rejects.toThrow("Wie heißt die Person?");
    await as("wim", A.saveFamilyAction, { id: F.duene, name: "" });
    await as("wim", A.savePersonAction, { id: P.dirk, name: "Dirki", kind: "mann" });
    expect((await group(db, "test-wim")).families.find((f) => f.id === F.duene)!.name).toBe("Dirki & Dora");
  });

  it("die Familienfunktionen prüfen Familie und Zugang auch ohne App", async () => {
    for (const [user, sql, error] of [
      ["test-pit", `select save_member('${P.willi}', '${F.palme}', 'x', 'kind')`, "WEG"],
      ["test-pit", `select save_member(null, '${F.welle}', 'x', 'kind')`, "KEIN_RECHT"],
      ["test-pit", `select save_member('${P.pia}', '${F.palme}', 'x', 'kind')`, "persons_child_no_login"],
      ["test-pit", "select set_member_removed(gen_random_uuid(), true)", "KEIN_RECHT"],
      ["test-pit", `select check_family('${F.palme}')`, "permission denied"],
      ["fremd", `select rename_family('${F.palme}', 'x')`, "KEIN_ZUGANG"],
      ["fremd", `select save_member(null, '${F.palme}', 'x', 'kind')`, "KEIN_ZUGANG"],
      ["fremd", `select set_member_removed('${P.pelle}', true)`, "KEIN_ZUGANG"],
    ]) {
      await expect(asUser(db, user, [{ text: sql }]), sql).rejects.toThrow(error);
    }
  });

  it("Freischalten legt ein Konto an und verknüpft es; vorhandene Adresse wird übernommen, doppelte abgelehnt", async () => {
    await as("wim", A.savePersonAction, { familyId: F.duene, name: "Dana", kind: "frau" });
    const dana = (await group(db, "test-wim")).persons.find((p) => p.name === "Dana")!;
    const createUser = vi.fn(async (_: { password: string }) => ({ data: { user: { id: "konto-dana" } }, error: null }));
    session.admin = { createUser, listUsers: vi.fn() };
    await as("wim", A.grantAccessAction, { id: dana.id, email: " Dana@Example.com " });
    expect(createUser.mock.calls[0][0]).toMatchObject({ email: "dana@example.com", name: "Dana", role: "user" });
    expect(createUser.mock.calls[0][0].password.length).toBeGreaterThan(40);
    expect((await loadGroup(db, "konto-dana"))?.me.name).toBe("Dana");

    await as("wim", A.savePersonAction, { familyId: F.duene, name: "Dan", kind: "mann" });
    const dan = (await group(db, "test-wim")).persons.find((p) => p.name === "Dan")!;
    session.admin = {
      createUser: async () => ({ data: null, error: { code: "USER_ALREADY_EXISTS" } }),
      listUsers: async () => ({ data: { users: [{ id: "konto-dana", email: "dana@example.com" }] }, error: null }),
    };
    await expect(as("wim", A.grantAccessAction, { id: dan.id, email: "dana@example.com" })).rejects.toThrow("gehört schon");
  });
});

describe("Events", () => {
  it("Männerevent: bei Männern oben, bei Frauen unter „Weitere Termine“, und umgekehrt", async () => {
    const men = await newEvent("pit", { audience: "maenner" });
    const women = await newEvent("kira", { audience: "frauen" });
    const picked = await newEvent("kira", { audience: "auswahl", people: [P.dirk, P.willi] });
    const lists = async (user: string) => {
      const a = agenda(await group(db, `test-${user}`), "2027-01-02");
      return { mine: a.mine.map((e) => e.id).sort(), others: a.others.map((e) => e.id).sort() };
    };
    expect(await lists("dirk")).toEqual({ mine: [men, picked].sort(), others: [women] });
    expect(await lists("dora")).toEqual({ mine: [women], others: [men, picked].sort() });
    // Kinder haben keinen Zugang: ihr Event steht bei den Eltern oben.
    expect((await lists("wanda")).mine).toEqual([women, picked].sort());
  });

  it("antworten nur für die eigene Familie; die Verwaltung für alle", async () => {
    const id = await newEvent();
    await as("wanda", A.respondAction, { id, status: "ja", person: [P.wim, P.wanda, P.willi, P.wilma] });
    await expect(as("wanda", A.respondAction, { id, status: "ja", person: P.pit })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await as("wim", A.respondAction, { id, status: "nein", person: P.pit });
    const g = await group(db, "test-wim");
    const a = attendance(g, g.events[0]);
    expect([a.coming.length, a.declined.map((p) => p.name)]).toEqual([4, ["Pit"]]);
  });

  it("Abstimmung: 2 bis 10 Vorschläge, festlegen nur wer angelegt hat, Stimmen werden zu Antworten", async () => {
    const poll = { when: "abstimmung", optionDay: ["2027-03-06", "2027-03-13", ""], optionTime: ["18:00", "", ""] };
    await expect(newEvent("pit", { ...poll, optionDay: ["2027-03-06"] })).rejects.toThrow("2 bis 10");
    const days = (n: number) => Array.from({ length: n }, (_, i) => `2027-03-${10 + i}`);
    await expect(newEvent("pit", { ...poll, optionDay: days(11) })).rejects.toThrow("2 bis 10");
    const many = await newEvent("pit", { ...poll, optionDay: days(10) });
    expect((await group(db, "test-pit")).options.filter((o) => o.eventId === many)).toHaveLength(10);
    const id = await newEvent("pit", poll);
    const option = (await group(db, "test-pit")).options.find((o) => o.eventId === id)!;
    expect(option).toMatchObject({ day: "2027-03-06", time: "18:00" });
    await as("kai", A.voteAction, { id: option.id, vote: "ja" });
    await as("dora", A.voteAction, { id: option.id, vote: "nein" });
    await as("dirk", A.voteAction, { id: option.id, vote: "vielleicht" });
    await expect(as("kai", A.fixDateAction, { id: option.id })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await expect(as("kai", A.saveEventAction, { ...EVENT, id })).rejects.toThrow("legt fest");
    await as("pit", A.fixDateAction, { id: option.id });
    const g = await group(db, "test-pit");
    const event = g.events.find((e) => e.id === id)!;
    expect(event).toMatchObject({ day: "2027-03-06", time: "18:00" });
    expect(attendance(g, event)).toMatchObject({ coming: [{ name: "Kai" }], declined: [{ name: "Dora" }] });
  });

  it("Aufgaben: nie mehr übernehmen als gebraucht", async () => {
    const id = await newEvent();
    await as("wim", A.addTaskAction, { id, title: "Salat", qty: "3" });
    const task = (await group(db, "test-wim")).tasks[0].id;
    await as("pit", A.claimTaskAction, { id: task, n: "2" });
    await expect(as("kai", A.claimTaskAction, { id: task, n: "2" })).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await as("kai", A.claimTaskAction, { id: task, n: "1" });
    await as("pit", A.claimTaskAction, { id: task, n: "0" });
    const g = await group(db, "test-wim");
    expect(openItems(g, g.events[0])).toEqual(["2 × Salat"]);
  });

  it("Gelöschtes lässt sich zurückholen, der Verlauf nennt Person und Zeitpunkt", async () => {
    const id = await newEvent();
    await as("pit", A.addTaskAction, { id, title: "Salat" });
    const task = (await group(db, "test-wim")).tasks[0].id;
    const exp = await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "10", families: [F.koralle, F.palme] });
    await as("pit", A.trashTaskAction, { id: task });
    await as("kira", A.trashExpenseAction, { id: exp });
    expect(await saldo()).toMatchObject({ palme: 0 });
    await as("dora", A.trashEventAction, { id });
    await as("dora", A.restoreAction, { kind: "event", id });
    await as("dora", A.restoreAction, { kind: "task", id: task });
    await expect(as("dora", A.restoreAction, { kind: "expense", id: exp })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await as("kai", A.restoreAction, { kind: "expense", id: exp });
    const g = await group(db, "test-wim");
    expect([g.events[0].deletedAt, g.tasks[0].deletedAt, g.expenses[0].deletedAt]).toEqual([null, null, null]);
    expect(await saldo()).toMatchObject({ palme: -500 });
    const log = await loadActivity(db, "test-wim", id, 50);
    expect(log.find((x) => x.text === "hat gelöscht: Salat")).toMatchObject({ personId: P.pit, at: expect.stringMatching(/^20\d\d-.*Z$/) });
  });

  it("Aufräumen: Gelöschtes nach 30 Tagen, Events nach 12 Monaten nur wenn alles ausgeglichen ist", async () => {
    const settled = await newEvent("wim", { title: "alt" });
    const paid = await expense("wim", settled, { mode: "familie", payer: F.welle, amount: "10", families: [F.palme] });
    await as("dora", A.startSettlementAction, {});
    const [t] = (await group(db, "test-wim")).transfers;
    await as("wim", A.markTransferAction, { id: t.id, received: "ja" });
    const debt = await newEvent("wim", { title: "Schulden" });
    await expense("wim", debt, { mode: "familie", payer: F.welle, amount: "10", families: [F.palme] });
    const fresh = await newEvent("wim", { title: "neu" });
    const trash = await newEvent("wim", { title: "Papierkorb" });
    await as("wim", A.trashEventAction, { id: trash });
    await owner.query("update events set starts_on = '2020-01-01' where id = any ($1)", [[settled, debt]]);
    await owner.query("update events set deleted_at = now() - interval '31 days' where id = $1", [trash]);
    await asUser(db, "test-dora", [{ text: "select cleanup()" }]);
    const g = await group(db, "test-wim");
    expect(g.events.map((e) => e.id).sort()).toEqual([debt, fresh].sort());
    expect(g.expenses.some((e) => e.id === paid)).toBe(false);
    expect(await saldo()).toMatchObject({ welle: 1000, palme: -1000 });
  });

  it("„Stand teilen“ nennt Termin, Zusagen und Offenes, aber keine Beträge und keine Adresse", async () => {
    const id = await newEvent("wim", { place: "Stadthalle", address: "Geheimweg 1" });
    await as("wim", A.respondAction, { id, status: "ja", person: [P.wim, P.wanda] });
    await as("pit", A.addGuestAction, { id, name: "Gustav" });
    await expense("kai", id, { mode: "menge", payer: F.koralle, qty: "10", unit: "35", title: "Karten" });
    const g = await group(db, "test-wim");
    const text = shareText(g, g.events[0], `https://ohana.example/termin/${id}`);
    expect(text).toContain("Termin: Sa., 16.1. · 19:11 Uhr, Stadthalle");
    expect(text).toContain("Dabei: Welle (2), Palme (1)");
    expect(text).toContain("Offen: 10 × Karten");
    expect(text).toContain(`/termin/${id}`);
    expect(text).not.toMatch(/€|Geheimweg/);
  });
});

describe("Ein Event für sich abrechnen", () => {
  const plan = (g: Awaited<ReturnType<typeof group>>, scope: string | null) =>
    runningSettlement(g, scope)!.transfers.map(({ from, to, cents }) => ({ from, to, cents }));

  it("R10: nur dieses Event, im Gesamtsaldo zählt es bis zum Eingang mit", async () => {
    const { men, r4 } = await referenceCases();
    expect(await saldo(men)).toEqual({ welle: -3000, palme: 6000, koralle: 0, duene: -3000 });
    await as("dirk", A.startSettlementAction, { scope: men });
    let g = await group(db, "test-wim");
    const transfers = runningSettlement(g, men)!.transfers;
    expect(transfers.map((t) => [t.from, t.to, t.cents]).sort()).toEqual([[F.welle, F.palme, 3000], [F.duene, F.palme, 3000]]);
    expect(runningSettlement(g, null)).toBeNull();
    expect(openDebts(g, null).some((d) => d.expenseId === r4)).toBe(false);
    expect(await saldo()).toEqual({ welle: -8134, palme: -3333, koralle: 14467, duene: -3000 });
    await expect(as("pit", A.markShareAction, { id: await shareId(r4, F.welle), paid: "ja" })).rejects.toThrow(ERROR_TEXT.IN_ABRECHNUNG);
    for (const t of transfers) await as("pit", A.markTransferAction, { id: t.id, received: "ja" });
    expect(await saldo()).toEqual({ welle: -5134, palme: -9333, koralle: 14467, duene: 0 });
    expect(await saldo(men)).toEqual({ welle: 0, palme: 0, koralle: 0, duene: 0 });

    // Ein Haken lässt sich zurücknehmen und steht dann wieder in beiden Salden.
    await as("pit", A.markTransferAction, { id: transfers.find((t) => t.from === F.duene)!.id, received: "nein" });
    expect((await saldo()).duene).toBe(-3000);
    g = await group(db, "test-wim");
    expect(eventCosts(g, g.events.find((e) => e.id === men)!)).toEqual({ total: 9000, own: 3000, inCashbox: false });
  });

  it("Kasse und Event laufen nebeneinander, ohne etwas doppelt abzurechnen", async () => {
    const { event, men } = await referenceCases();
    await as("dirk", A.startSettlementAction, { scope: men });
    await as("kai", A.startSettlementAction, {});
    const g = await group(db, "test-wim");
    expect(plan(g, null)).toEqual([{ from: F.palme, to: F.koralle, cents: 9333 }, { from: F.welle, to: F.koralle, cents: 5134 }]);
    expect(await saldo()).toEqual({ welle: -8134, palme: -3333, koralle: 14467, duene: -3000 });
    await expect(as("kai", A.startSettlementAction, { scope: event })).rejects.toThrow(ERROR_TEXT.NICHTS_OFFEN);
    await expect(as("kai", A.startSettlementAction, { scope: men })).rejects.toThrow(ERROR_TEXT.LAEUFT_SCHON);
    expect(eventCosts(g, g.events.find((e) => e.id === event)!)).toMatchObject({ inCashbox: true });
  });

  it("abbrechen gibt die Anteile an den laufenden Saldo zurück; umschalten geht vorher nicht", async () => {
    const { men } = await referenceCases();
    await as("dirk", A.startSettlementAction, { scope: men });
    await expect(as("pit", A.saveEventAction, { ...EVENT, id: men, separate: "on" })).rejects.toThrow(ERROR_TEXT.SCHON_ABGERECHNET);
    const { settlement } = runningSettlement(await group(db, "test-wim"), men)!;
    await as("dirk", A.cancelSettlementAction, { id: settlement.id });
    const g = await group(db, "test-wim");
    expect(openDebts(g, men)).toHaveLength(2);
    expect(openDebts(g, null).filter((d) => d.eventId === men)).toHaveLength(2);
  });
});

describe("Kosten: Rechte und Schutz vor doppeltem Bezahlen", () => {
  it("abhaken darf nur, wer eingetragen hat, und die zahlende Familie, nie die eigene Schuld", async () => {
    const id = await newEvent();
    // Pit trägt ein, was Koralle bezahlt hat; Palme schuldet selbst.
    const exp = await expense("pit", id, { mode: "familie", payer: F.koralle, amount: "30", families: [F.welle, F.palme, F.koralle] });
    const welle = await shareId(exp, F.welle);
    const palme = await shareId(exp, F.palme);
    for (const user of ["wim", "dora"]) await expect(as(user, A.markShareAction, { id: welle, paid: "ja" })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await expect(as("pit", A.markShareAction, { id: palme, paid: "ja" })).rejects.toThrow(ERROR_TEXT.NICHT_SELBST);
    await as("pit", A.markShareAction, { id: welle, paid: "ja" });
    await as("kira", A.markShareAction, { id: palme, paid: "ja" });
    expect(await saldo()).toEqual({ welle: 0, palme: 0, koralle: 0, duene: 0 });
    await as("kira", A.markShareAction, { id: palme, paid: "nein" });
    expect(await saldo()).toMatchObject({ palme: -1000, koralle: 1000 });
  });

  it("was abgehakt oder in einer Abrechnung ist, lässt sich weder ändern noch noch einmal bezahlen", async () => {
    const id = await newEvent();
    const values = { mode: "familie", payer: F.koralle, amount: "30", families: [F.welle, F.palme, F.koralle] };
    const exp = await expense("kai", id, values);
    await as("kai", A.markShareAction, { id: await shareId(exp, F.welle), paid: "ja" });
    await expect(as("kai", A.saveExpenseAction, { ...values, id: exp, eventId: id, title: "neu" })).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
    await expect(as("kai", A.trashExpenseAction, { id: exp })).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
    await expect(as("kai", A.trashEventAction, { id })).rejects.toThrow(ERROR_TEXT.NOCH_OFFEN);
    await as("dora", A.startSettlementAction, {});
    await expect(as("kai", A.markShareAction, { id: await shareId(exp, F.palme), paid: "ja" })).rejects.toThrow(ERROR_TEXT.IN_ABRECHNUNG);
    await expect(as("wim", A.startSettlementAction, {})).rejects.toThrow(ERROR_TEXT.LAEUFT_SCHON);
    const [t] = (await group(db, "test-wim")).transfers;
    expect(t.cents).toBe(1000); // nur der noch offene Anteil
    for (const user of ["pit", "wim"]) await expect(as(user, A.markTransferAction, { id: t.id, received: "ja" })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
  });

  it("Abrechnung abbrechen geht nur, solange kein Eingang abgehakt ist", async () => {
    const id = await newEvent();
    await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "30", families: [F.welle, F.palme, F.koralle] });
    const before = await saldo();
    await as("dora", A.startSettlementAction, {});
    const s1 = (await group(db, "test-wim")).settlements[0].id;
    await expect(as("pit", A.cancelSettlementAction, { id: s1 })).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await as("dora", A.cancelSettlementAction, { id: s1 });
    expect(await saldo()).toEqual(before);
    await as("dora", A.startSettlementAction, {});
    const g = await group(db, "test-wim");
    const s2 = runningSettlement(g, null)!;
    await as("kai", A.markTransferAction, { id: s2.transfers[0].id, received: "ja" });
    await expect(as("dora", A.cancelSettlementAction, { id: s2.settlement.id })).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
  });

  it("die Datenbank lehnt Zahlungen ab, die nicht genau zu den offenen Anteilen passen", async () => {
    const id = await newEvent();
    const exp = await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "30", families: [F.welle, F.palme, F.koralle] });
    const shares = [await shareId(exp, F.welle), await shareId(exp, F.palme)];
    const start = (s: string[], from: string[], to: string[], cents: number[]) =>
      asUser(db, "test-dora", [{ text: "select start_settlement(null, $1::uuid[], $2::uuid[], $3::uuid[], $4::bigint[])", params: [s, from, to, cents] }]);
    await expect(start(shares.slice(1), [F.palme], [F.koralle], [1000])).rejects.toThrow("VERALTET");
    await expect(start(shares, [F.welle, F.palme], [F.koralle, F.koralle], [1000, 900])).rejects.toThrow("VERALTET");
    await expect(start(shares, [F.welle, F.palme], [F.koralle, F.duene], [1000, 1000])).rejects.toThrow("VERALTET");
    await start(shares, [F.welle, F.palme], [F.koralle, F.koralle], [1000, 1000]);
  });

  it("die letzte Karte bekommt nur eine Familie; bezahlte Karten bleiben gezählt", async () => {
    const id = await newEvent();
    const exp = await expense("kai", id, { mode: "menge", payer: F.koralle, qty: "3", unit: "12,50", own: "1" });
    await as("wim", A.setQuantityAction, { id: exp, n: "1" });
    const both = await Promise.allSettled(
      ["test-pit", "test-dora"].map((u, i) =>
        asUser(db, u, [{ text: "select set_quantity($1, $2, 1)", params: [exp, i === 0 ? F.palme : F.duene] }]),
      ),
    );
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(as("wim", A.setQuantityAction, { id: exp, n: "2" })).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await as("kai", A.markShareAction, { id: await shareId(exp, F.welle), paid: "ja" });
    await expect(as("wim", A.setQuantityAction, { id: exp, n: "0" })).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
    await expect(asUser(db, "test-pit", [{ text: "select set_quantity($1, $2, 0)", params: [exp, F.duene] }])).rejects.toThrow("KEIN_RECHT");
  });

  it("Ausgabe ändern: nur Berechtigte; Preis pro Stück rechnet genommene Karten neu", async () => {
    const id = await newEvent();
    const exp = await expense("kai", id, { mode: "menge", payer: F.koralle, qty: "4", unit: "10" });
    await as("pit", A.setQuantityAction, { id: exp, n: "3" });
    const change = (user: string, v: Record<string, string>) =>
      as(user, A.saveExpenseAction, { id: exp, eventId: id, title: "Karten", mode: "menge", payer: F.koralle, qty: "4", unit: "12", ...v });
    await expect(change("pit", {})).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await expect(change("kira", { qty: "2" })).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await change("kira", {});
    expect(await saldo()).toMatchObject({ palme: -3600, koralle: 3600 });
  });

  it("offene Anteile, die sich genau aufheben, sind ohne Zahlung erledigt", async () => {
    const id = await newEvent();
    await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "10", families: [F.palme] });
    await expense("pit", id, { mode: "familie", payer: F.palme, amount: "10", families: [F.koralle] });
    await as("dora", A.startSettlementAction, {});
    const g = await group(db, "test-wim");
    expect(openDebts(g, null)).toEqual([]);
    expect(g.transfers).toEqual([]);
    await expect(as("dora", A.startSettlementAction, {})).rejects.toThrow(ERROR_TEXT.NICHTS_OFFEN);
  });

  it("getrennt abrechnen lässt sich nicht umschalten, sobald Anteile in einer Abrechnung stecken, auch in einer fertigen", async () => {
    const id = await newEvent();
    await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "10", families: [F.palme] });
    await as("dora", A.startSettlementAction, {});
    const change = () => as("wim", A.saveEventAction, { ...EVENT, id, separate: "on" });
    await expect(change()).rejects.toThrow(ERROR_TEXT.SCHON_ABGERECHNET);
    const [t] = (await group(db, "test-wim")).transfers;
    await as("kai", A.markTransferAction, { id: t.id, received: "ja" });
    await expect(change()).rejects.toThrow(ERROR_TEXT.SCHON_ABGERECHNET);
  });

  it("an einem gelöschten Event lässt sich nichts mehr nehmen oder umhaken, auch nicht mit einer alten Seite", async () => {
    const id = await newEvent();
    const exp = await expense("kai", id, { mode: "menge", payer: F.koralle, qty: "3", unit: "10" });
    await as("wim", A.setQuantityAction, { id: exp, n: "1" });
    const paid = await shareId(exp, F.welle);
    await as("kai", A.markShareAction, { id: paid, paid: "ja" });
    await as("dora", A.trashEventAction, { id });
    await expect(as("pit", A.setQuantityAction, { id: exp, n: "1" })).rejects.toThrow(ERROR_TEXT.WEG);
    await expect(as("kai", A.markShareAction, { id: paid, paid: "nein" })).rejects.toThrow(ERROR_TEXT.WEG);
  });

  it("eine getrennte Abrechnung lässt sich nach dem Löschen des Events nicht wieder öffnen", async () => {
    const id = await newEvent("wim", { separate: "on" });
    await expense("kai", id, { mode: "familie", payer: F.koralle, amount: "10", families: [F.palme] });
    await as("dora", A.startSettlementAction, { scope: id });
    const [t] = (await group(db, "test-wim")).transfers;
    await as("kai", A.markTransferAction, { id: t.id, received: "ja" });
    await as("kai", A.markTransferAction, { id: t.id, received: "nein" });
    await as("kai", A.markTransferAction, { id: t.id, received: "ja" });
    await as("dora", A.trashEventAction, { id });
    await expect(as("kai", A.markTransferAction, { id: t.id, received: "nein" })).rejects.toThrow(ERROR_TEXT.WEG);
  });

  it("ein entfernter Gast bleibt Teil der Ausgabe, wenn man nur den Titel ändert, auch nach 30 Tagen", async () => {
    const id = await newEvent();
    await as("pit", A.addGuestAction, { id, name: "Gustav" });
    const guest = (await group(db, "test-wim")).guests[0].id;
    const values = { mode: "person", payer: F.koralle, amount: "20", participants: [P.kai, guest] };
    const exp = await expense("kai", id, values);
    await as("pit", A.removeGuestAction, { id: guest });
    await owner.query("update guests set deleted_at = now() - interval '31 days'");
    await asUser(db, "test-dora", [{ text: "select cleanup()" }]);
    await as("kai", A.saveExpenseAction, { ...values, id: exp, eventId: id, title: "neuer Titel" });
    expect(await sharesOf(exp)).toEqual({ [F.palme]: 1000, [F.koralle]: 1000 });
  });
});

describe("Gleiche Vornamen", () => {
  it("bekommen im Teilen-Text und im Verlauf die Familie dazu, eindeutige bleiben kurz", async () => {
    await as("wim", A.savePersonAction, { familyId: F.palme, name: "Willi", kind: "kind" });
    const id = await newEvent();
    await as("wanda", A.respondAction, { id, status: "ja", person: [P.wanda, P.willi] });
    const g = await group(db, "test-wim");
    const text = shareText(g, g.events[0], "https://ohana.example");
    expect(text).toContain("Willi (Palme)");
    expect(text).toMatch(/Antwort fehlt: .*Pia/);
    expect(text).not.toContain("Pia (");
    expect((await loadActivity(db, "test-wim", id, 1))[0].text).toBe("sagt zu für Wanda, Willi (Welle)");
  });
});

describe("Wer bei einer Ausgabe zur Wahl steht", () => {
  const names = (x: { name: string }[]) => x.map((c) => c.name).sort();
  const choices = async (eventId: string, expenseId?: string) => {
    const g = await group(db, "test-wim");
    const c = expenseChoices(g, g.events.find((e) => e.id === eventId)!, g.expenses.find((e) => e.id === expenseId));
    const name = (id: string) => [...g.persons, ...g.guests, ...g.families].find((x) => x.id === id)!.name;
    return { shown: names(c.shown), more: names(c.more), people: c.chosenPeople.map(name).sort(), families: c.chosenFamilies.map(name).sort() };
  };

  it("Herrensitzung: nur Teilnehmende, alle angehakt; Eingeladene ohne Zusage eingeklappt; nie Frauen oder Kinder", async () => {
    const id = await newEvent("wim", { audience: "maenner" });
    expect(await choices(id)).toMatchObject({ shown: ["Dirk", "Kai", "Pit", "Wim"], more: [], people: ["Dirk", "Kai", "Pit", "Wim"] });
    await as("wim", A.respondAction, { id, status: "ja", person: [P.wim, P.pit, P.dirk] });
    await as("kai", A.respondAction, { id, status: "nein", person: P.kai });
    await as("pit", A.addGuestAction, { id, name: "Gustav" });
    expect(await choices(id)).toEqual({
      shown: ["Dirk", "Gustav", "Pit", "Wim"],
      more: ["Kai"],
      people: ["Dirk", "Gustav", "Pit", "Wim"],
      families: ["Düne", "Palme", "Welle"],
    });
  });

  it("beim Ändern bleibt die gespeicherte Auswahl, auch wenn jemand inzwischen abgesagt hat", async () => {
    const id = await newEvent("wim", { audience: "maenner" });
    await as("wim", A.respondAction, { id, status: "ja", person: [P.wim, P.pit, P.dirk] });
    const exp = await expense("wim", id, { mode: "person", payer: F.welle, amount: "20", participants: [P.wim, P.pit] });
    await as("pit", A.respondAction, { id, status: "nein", person: P.pit });
    expect(await choices(id, exp)).toMatchObject({ shown: ["Dirk", "Pit", "Wim"], people: ["Pit", "Wim"] });
    const fam = await expense("wim", id, { mode: "familie", payer: F.welle, amount: "20", families: [F.koralle] });
    expect(await choices(id, fam)).toMatchObject({ families: ["Koralle"] });
  });

  it("„Nur Erwachsene“ lädt alle außer Kindern ein", async () => {
    const id = await newEvent("wim", { audience: "erwachsene" });
    expect((await choices(id)).shown).toEqual(["Dirk", "Dora", "Kai", "Kira", "Pia", "Pit", "Wanda", "Wim"]);
  });

  it("statt der Familie stehen die Vornamen der eingeladenen Erwachsenen da", async () => {
    await newEvent();
    await newEvent("wim", { audience: "maenner" });
    await newEvent("wim", { audience: "auswahl", people: P.pelle });
    await owner.query("update persons set name = 'Wanda' where id = $1", [P.pia]);
    const g = await group(db, "test-wim");
    const names = (audience: string, family: string) => familyPeople(g, g.events.find((e) => e.audience === audience)!, family);
    expect([names("alle", F.palme), names("maenner", F.palme), names("auswahl", F.palme)]).toEqual(["Pit & Wanda", "Pit", "Pit & Wanda"]);
    await newEvent("wim", { audience: "frauen" });
    const h = await group(db, "test-wim");
    expect(familyPeople(h, h.events.find((e) => e.audience === "frauen")!, F.palme)).toBe("Wanda (Palme)");
  });
});
