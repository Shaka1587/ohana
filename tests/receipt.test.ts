/** Restaurantrechnung (docs/auftraege/002.md). Referenzwerte R8 und R9 sind verbindlich. */
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../lib/db";
import { F, P, createTestDb, form, group } from "./helpers";

const session = vi.hoisted(() => ({ user: null as string | null, db: null as unknown}));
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
vi.mock("../lib/auth/server", () => ({ getSessionUserId: async () => session.user, getAuth: () => ({}) }));
vi.mock("../lib/db", async (original) => ({ ...(await original<typeof import("../lib/db")>()), getAppDb: async () => session.db }));

import * as A from "../app/actions";
import { asUser } from "../lib/db";
import { ERROR_TEXT } from "../lib/errors";
import { unitsFor } from "../lib/forms";
import { MAX_PHOTO_BYTES, amountLabel, ReadError, parseAnswer, photoType, readPhoto, receiptItems, receiptSummary } from "../lib/receipt";
import { balances, openDebts, planPayments, runningSettlement } from "../lib/split";
import { eaters, eventCosts, openItems } from "../lib/view";

let db: Db;
let owner: PGlite;
beforeEach(async () => {
  ({ db, owner } = await createTestDb());
  session.db = db;
});

type Values = Record<string, string | string[]>;
async function as(user: string, action: (f: FormData) => Promise<A.ActionResult>, values: Values): Promise<string> {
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
type Line = [qty: number, title: string, price: string, id?: string];
const columns = (lines: Line[]): Values => ({
  itemId: lines.map((l) => l[3] ?? ""), itemQty: lines.map((l) => String(l[0])), itemTitle: lines.map((l) => l[1]), itemPrice: lines.map((l) => l[2]),
});
const now = () => group(db, "test-wim");
async function newReceipt(lines: Line[], amount: string, values: Values = {}) {
  const event = (await as("pit", A.saveEventAction, { title: "Essen", when: "offen", audience: "alle", ...values })).replace("/termin/", "");
  const to = await as("pit", A.saveReceiptAction, { eventId: event, title: "Gasthaus", payer: F.palme, amount, ...columns(lines) });
  const id = (await now()).expenses.at(-1)!.id;
  expect(to).toBe(`/termin/${event}/ausgabe/${id}/rechnung`);
  return { event, id };
}
const item = async (title: string) => (await now()).items.find((i) => i.title === title)!.id;
const claim = async (user: string, title: string, family: string, n: number, units?: number) => {
  const i = (await now()).items.find((x) => x.title === title)!;
  return as(user, A.claimItemAction, { id: i.id, family, n: String(n), units: String(units ?? i.units) });
};
const due = async (id: string) => {
  const sum: Record<string, number> = {};
  for (const s of (await now()).shares.filter((x) => x.expenseId === id)) sum[s.familyId] = (sum[s.familyId] ?? 0) + s.cents;
  return sum;
};
const DINNER: Line[] = [[10, "Bier", "40"], [2, "Schnitzel", "36"], [4, "Platte", "24"]];

async function r8() {
  const r = await newReceipt(DINNER, "110");
  await claim("wim", "Bier", F.welle, 3);
  await claim("wanda", "Schnitzel", F.welle, 1);
  await claim("wim", "Platte", F.welle, 1);
  await claim("kai", "Bier", F.koralle, 5);
  await claim("kai", "Platte", F.koralle, 1);
  return r;
}

describe("Referenzwerte Rechnung", () => {
  it("R8: Teilmengen und Trinkgeld anteilig", async () => {
    const { event, id } = await r8();
    expect(await due(id)).toEqual({ [F.welle]: 3960, [F.koralle]: 2860 });
    let g = await now();
    expect(receiptSummary(g, g.expenses.at(-1)!)).toEqual({ sum: 10000, extra: 1000, openPieces: 5, openCents: 4180 });
    expect(openItems(g, g.events.find((e) => e.id === event)!)).toEqual(["Rechnung Gasthaus ankreuzen"]);
    // Die zahlende Familie trägt schon jetzt, was noch offen ist; die anderen nur ihre Kreuze.
    const own = async (user: string) => {
      const x = await group(db, `test-${user}`);
      return eventCosts(x, x.events.find((e) => e.id === event)!)!.own;
    };
    expect([await own("pit"), await own("wim"), await own("dirk")]).toEqual([4180, 3960, 0]);
    await claim("pia", "Bier", F.palme, 2);
    expect(await own("pit")).toBe(4180);
    await claim("pia", "Schnitzel", F.palme, 1);
    await claim("pia", "Platte", F.palme, 2);
    expect(await due(id)).toEqual({ [F.welle]: 3960, [F.koralle]: 2860, [F.palme]: 4180 });
    g = await now();
    expect(receiptSummary(g, g.expenses.at(-1)!)).toMatchObject({ openPieces: 0, openCents: 0 });
    expect(openItems(g, g.events.find((e) => e.id === event)!)).toEqual([]);
    expect([...balances(g, null)]).toEqual([[F.welle, -3960], [F.palme, 6820], [F.koralle, -2860], [F.duene, 0]]);
  });

  it("R9: übrige Cent trägt die zahlende Familie", async () => {
    const { id } = await newReceipt([[3, "Kaffee", "10"]], "10");
    for (const [user, family] of [["wim", F.welle], ["pit", F.palme], ["kai", F.koralle]] as const) await claim(user, "Kaffee", family, 1);
    expect(await due(id)).toEqual({ [F.welle]: 333, [F.palme]: 334, [F.koralle]: 333 });
  });

  it("rundet exakt ab: 15,79999… € bleiben 15,79 €, und 1/3 + 2/3 sind genau 1", async () => {
    const { id } = await newReceipt([[3, "A", "26,66"], [7, "B", "41,48"], [11, "C", "25,55"]], "86,39");
    for (const title of ["A", "B", "C"]) await claim("wim", title, F.welle, 1);
    expect(await due(id)).toEqual({ [F.welle]: 1579 });
    const thirds = await newReceipt([[3, "D", "0,10"], [3, "E", "0,10"], [1, "F", "0,10"]], "0,30");
    await claim("kai", "D", F.koralle, 1);
    await claim("kai", "E", F.koralle, 2);
    expect(await due(thirds.id)).toEqual({ [F.koralle]: 10 });
  });

  it("Zufallsfälle: Summe ist immer der Betrag, Anteile hängen nicht von der Reihenfolge ab", async () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const users = [["wim", F.welle], ["pit", F.palme], ["kai", F.koralle], ["dirk", F.duene]] as const;
    for (let run = 0; run < 12; run++) {
      const lines: Line[] = Array.from({ length: 1 + random(5) }, (_, i) => [1 + random(7), `P${run}-${i}`, `${random(60)},${String(1 + random(99)).padStart(2, "0")}`]);
      const { id } = await newReceipt(lines, `${20 + random(300)},${String(random(100)).padStart(2, "0")}`);
      // Exakt mit gemeinsamem Nenner 420 (Mengen bis 7).
      const weight: Record<string, bigint> = {};
      for (const [qty, title, price] of lines) {
        let left = qty;
        for (const [i, [user, family]] of users.entries()) {
          const n = i === 3 ? left : random(left + 1);
          left -= n;
          if (n > 0) await claim(user, title, family, n);
          weight[family] = (weight[family] ?? BigInt(0)) + (BigInt(price.replace(",", "")) * BigInt(n) * BigInt(420)) / BigInt(qty);
        }
      }
      const g = await now();
      const expense = g.expenses.at(-1)!;
      const shares = await due(id);
      const sum = Object.values(weight).reduce((a, b) => a + b, BigInt(0));
      expect(Object.values(shares).reduce((a, b) => a + b, 0)).toBe(expense.amount);
      for (const [, family] of users) if (family !== F.palme) expect(shares[family] ?? 0).toBe(Number((BigInt(expense.amount) * weight[family]) / sum));
    }
  }, 60_000);
});

describe("Teilen", () => {
  const split = async (user: string, title: string, units: number) => as(user, A.splitItemAction, { id: await item(title), units: String(units) });

  it("R11: Flasche durch 4, Platte für 3 von selbst in drei Teilen", async () => {
    const { id } = await newReceipt([[1, "Wein", "30"], [1, "Platte für 3", "90"]], "132");
    await split("kai", "Wein", 4);
    await claim("wim", "Wein", F.welle, 1);
    await claim("wim", "Platte für 3", F.welle, 1);
    await claim("kai", "Wein", F.koralle, 2);
    await claim("kai", "Platte für 3", F.koralle, 1);
    await expect(claim("dirk", "Platte für 3", F.duene, 2)).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await claim("pit", "Wein", F.palme, 1);
    await claim("pit", "Platte für 3", F.palme, 1);
    expect(await due(id)).toEqual({ [F.welle]: 4125, [F.koralle]: 4950, [F.palme]: 4125 });
    const g = await now();
    expect(receiptSummary(g, g.expenses.at(-1)!)).toMatchObject({ openPieces: 0, openCents: 0 });
  });

  it("R12: mehrere Flaschen werden zusammen durch die Zahl der Leute geteilt", async () => {
    const { id } = await newReceipt([[3, "Wein", "90"]], "90");
    await split("kai", "Wein", 6);
    expect(receiptItems(await now(), id)[0]).toMatchObject({ qty: 3, units: 6, free: 6 });
    await claim("wim", "Wein", F.welle, 2);
    await claim("kai", "Wein", F.koralle, 3);
    await expect(claim("dirk", "Wein", F.duene, 2)).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await claim("pit", "Wein", F.palme, 1);
    expect(await due(id)).toEqual({ [F.welle]: 3000, [F.koralle]: 4500, [F.palme]: 1500 });
  });

  it("nachträglich teilen rechnet Kreuze um und ändert keinen Betrag, auch keinen bezahlten", async () => {
    const { id } = await newReceipt([[2, "Wein", "60"]], "60");
    await claim("wim", "Wein", F.welle, 1);
    const welle = (await now()).shares.find((s) => s.expenseId === id && s.familyId === F.welle)!.id;
    await as("pit", A.markShareAction, { id: welle, paid: "ja" });
    await split("dora", "Wein", 6);
    expect(await due(id)).toEqual({ [F.welle]: 3000 });
    expect(receiptItems(await now(), id)[0]).toMatchObject({ units: 6, free: 3, by: [{ qty: 3 }] });
    await claim("kai", "Wein", F.koralle, 1);
    expect(await due(id)).toEqual({ [F.welle]: 3000, [F.koralle]: 1000 });
    // 1/6 lässt sich nicht in Viertel umrechnen, wohl aber in Zwölftel.
    await expect(split("dora", "Wein", 4)).rejects.toThrow(ERROR_TEXT.TEILUNG);
    await split("dora", "Wein", 12);
    expect(receiptItems(await now(), id)[0].by.map((x) => x.qty)).toEqual([6, 2]);
    await expect(split("dora", "Wein", 51)).rejects.toThrow(ERROR_TEXT.SUMME);
  });

  it("Teilung aufheben geht, solange die Kreuze ganze Stück ergeben", async () => {
    const { id } = await newReceipt([[3, "Wein", "90"]], "90");
    await split("kai", "Wein", 6);
    await claim("kai", "Wein", F.koralle, 2);
    await split("kai", "Wein", 3);
    expect(receiptItems(await now(), id)[0]).toMatchObject({ qty: 3, units: 3, by: [{ qty: 1 }] });
  });

  it("wer noch eine alte Teilung sieht, kreuzt nichts Falsches an", async () => {
    const { id } = await newReceipt([[1, "Wein", "30"]], "30");
    await split("kai", "Wein", 2);
    await split("dora", "Wein", 1);
    await expect(claim("wim", "Wein", F.welle, 1, 2)).rejects.toThrow(ERROR_TEXT.VERALTET);
    expect(await due(id)).toEqual({});
  });

  it("beim Ändern der Rechnung bleibt die Teilung bekannter Posten", async () => {
    const { event, id } = await newReceipt([[1, "Wein", "30"]], "30");
    await split("kai", "Wein", 4);
    await claim("kai", "Wein", F.koralle, 3);
    await as("pit", A.saveReceiptAction, { id, eventId: event, title: "x", payer: F.palme, amount: "40", ...columns([[1, "Rotwein für 2", "40", await item("Wein")]]) });
    expect((await now()).items[0]).toMatchObject({ title: "Rotwein für 2", units: 4 });
    expect(await due(id)).toEqual({ [F.koralle]: 3000 });
    // Ungeteilt folgt sie der neuen Stückzahl.
    const beer = await newReceipt([[2, "Bier", "8"]], "8");
    await as("pit", A.saveReceiptAction, { id: beer.id, eventId: beer.event, title: "x", payer: F.palme, amount: "12", ...columns([[3, "Bier", "12", await item("Bier")]]) });
    expect((await now()).items.find((i) => i.title === "Bier")).toMatchObject({ qty: 3, units: 3 });
  });

  it("erkennt „für 3“ im Namen, aber keine Preise oder Mengen", () => {
    expect(["Fischplatte für 3", "Vorsp.platte f. 4 P.", "Platte für 2 Personen", "Menü für 25 €", "Wein für 1", "Bier 0,3", "Platte für 2,5"].map((t) => unitsFor(t, 1))).toEqual([3, 4, 2, 1, 1, 1, 1]);
    expect([unitsFor("Grillplatte für 2", 2), unitsFor("Bier", 7), unitsFor("Menü für 20", 9)]).toEqual([4, 7, 9]);
    const wine = { qty: 3, units: 6 };
    expect([amountLabel(1, wine), amountLabel(6, wine), amountLabel(0, wine), amountLabel(2, { qty: 3, units: 3 })]).toEqual(["1/6", "6/6", "0", "2"]);
  });
});

describe("Rechnung: Rechte und Schutz", () => {
  it("nie mehr als auf der Rechnung steht; nur für die eigene Familie, außer man hat eingetragen, bezahlt oder verwaltet", async () => {
    await newReceipt(DINNER, "100");
    await claim("kai", "Schnitzel", F.koralle, 1);
    await expect(claim("wim", "Schnitzel", F.welle, 2)).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await expect(claim("kai", "Bier", F.welle, 1)).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await claim("pia", "Bier", F.duene, 1); // zahlende Familie
    await claim("wim", "Bier", F.koralle, 1); // Verwaltung
    await claim("kai", "Schnitzel", F.koralle, 0);
    expect(receiptItems(await now(), (await now()).expenses.at(-1)!.id).map((i) => i.free)).toEqual([8, 2, 4]);
  });

  it("Bezahltes bleibt: weniger geht nicht mehr, mehr wird ein neuer offener Anteil, andere bleiben unberührt", async () => {
    const { event, id } = await r8();
    const welle = (await now()).shares.find((s) => s.expenseId === id && s.familyId === F.welle)!.id;
    await as("pit", A.markShareAction, { id: welle, paid: "ja" });
    await expect(claim("wim", "Bier", F.welle, 2)).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
    await claim("wim", "Bier", F.welle, 4);
    await claim("kai", "Bier", F.koralle, 6);
    const shares = (await now()).shares.filter((s) => s.expenseId === id && s.familyId === F.welle);
    expect(shares.map((s) => [s.cents, s.paid]).sort()).toEqual([[3960, true], [440, false]]);
    await expect(as("pit", A.saveReceiptAction, { id, eventId: event, title: "x", payer: F.palme, amount: "1", ...columns(DINNER) })).rejects.toThrow(ERROR_TEXT.SCHON_BEZAHLT);
  });

  it("wer noch den alten Betrag sieht, kann ihn nicht mehr abhaken; Abrechnung über alles geht auf", async () => {
    const { id } = await r8();
    const old = (await now()).shares.find((s) => s.expenseId === id && s.familyId === F.welle)!.id;
    await claim("wim", "Bier", F.welle, 1);
    await expect(as("pit", A.markShareAction, { id: old, paid: "ja" })).rejects.toThrow(ERROR_TEXT.WEG);
    await as("wim", A.startSettlementAction, {});
    const g = await now();
    expect(openDebts(g, null)).toEqual([]);
    expect(runningSettlement(g, null)!.transfers.map((t) => [t.from, t.to, t.cents])).toEqual([[F.welle, F.palme, 3080], [F.koralle, F.palme, 2860]]);
    await claim("pit", "Platte", F.palme, 2); // ankreuzen geht weiter und ändert Abgerechnetes nicht
    expect(planPayments(openDebts(await now(), null), g.families)).toEqual([]);
  });

  it("ändern behält Kreuze an bekannten Posten, rechnet neu und lehnt zu kleine Mengen ab", async () => {
    const { event, id } = await r8();
    const ids = Object.fromEntries((await now()).items.map((i) => [i.title, i.id]));
    const save = (user: string, lines: Line[], amount: string, payer = F.palme) =>
      as(user, A.saveReceiptAction, { id, eventId: event, title: "Gasthaus", payer, amount, ...columns(lines) });
    await expect(save("pit", [[7, "Bier", "28", ids.Bier]], "28")).rejects.toThrow(ERROR_TEXT.NICHT_GENUG);
    await expect(save("dirk", [[10, "Bier", "40", ids.Bier]], "40")).rejects.toThrow(ERROR_TEXT.KEIN_RECHT);
    await save("pit", [[10, "Kölsch", "50", ids.Bier], [1, "Wasser", "5"]], "55", F.welle);
    expect(await due(id)).toEqual({ [F.welle]: 1500, [F.koralle]: 2500 });
    expect((await now()).items.map((i) => i.title)).toEqual(["Kölsch", "Wasser"]);
  });

  it("Rechnung und andere Aufteilungen lassen sich nicht ineinander umwandeln, auch nicht direkt in der Datenbank", async () => {
    const { event, id } = await r8();
    await expect(as("pit", A.saveExpenseAction, { id, eventId: event, title: "x", mode: "familie", payer: F.palme, amount: "1", families: [F.welle] })).rejects.toThrow(ERROR_TEXT.SUMME);
    await expect(
      asUser(db, "test-pit", [{ text: `select save_expense(true, gen_random_uuid(), $1, 'x', 'rechnung', $2, 100, null, null, '{}', array[$2::uuid], array[100::bigint])`, params: [event, F.palme] }]),
    ).rejects.toThrow("SUMME");
    await as("pit", A.saveExpenseAction, { eventId: event, title: "Taxi", mode: "familie", payer: F.palme, amount: "10", families: [F.welle] });
    const taxi = (await now()).expenses.find((e) => e.title === "Taxi")!.id;
    await expect(as("pit", A.saveReceiptAction, { id: taxi, eventId: event, title: "x", payer: F.palme, amount: "1", ...columns(DINNER) })).rejects.toThrow(ERROR_TEXT.WEG);
  });

  it("Posten einer anderen Rechnung lassen sich nicht kapern", async () => {
    await r8();
    const foreign = await item("Bier");
    await expect(newReceipt([[1, "Meins", "1", foreign]], "1")).rejects.toThrow(ERROR_TEXT.WEG);
    expect(await item("Bier")).toBe(foreign);
  });

  it("gelöscht: nicht mehr ankreuzbar, wiederherstellbar; nach 30 Tagen samt Posten weg", async () => {
    const { id } = await newReceipt(DINNER, "100");
    const bier = await item("Bier");
    await claim("wim", "Bier", F.welle, 1);
    await as("pit", A.trashExpenseAction, { id });
    await expect(asUser(db, "test-wim", [{ text: "select claim_item($1, $2, 2, 1)", params: [bier, F.welle] }])).rejects.toThrow("WEG");
    await as("pit", A.restoreAction, { kind: "expense", id });
    expect(await due(id)).toEqual({ [F.welle]: 400 });
    await as("pit", A.trashExpenseAction, { id });
    await owner.exec("update expenses set deleted_at = now() - interval '31 days'");
    await asUser(db, "test-wim", [{ text: "select cleanup()" }]);
    expect((await now()).items).toEqual([]);
  });

  it("leere Zeilen zählen nicht, halbe und falsche werden benannt", async () => {
    await newReceipt([[1, "", ""], [1, "Cola", "3,50"]], "3,50");
    expect((await now()).items).toHaveLength(1);
    await expect(newReceipt([[1, "", ""]], "1")).rejects.toThrow("mindestens einen Posten");
    await expect(newReceipt([[1, "Cola", ""]], "1")).rejects.toThrow("Posten 1 (Cola): bitte den Preis");
    await expect(newReceipt([[0, "Cola", "1"]], "1")).rejects.toThrow("Anzahl von 1 bis 999");
  });

  it("Herrenabend: statt der Familie steht der Name der Person da", async () => {
    const { event, id } = await newReceipt(DINNER, "100", { audience: "maenner" });
    await as("wim", A.respondAction, { id: event, status: "ja", person: [P.wim, P.pit, P.kai] });
    const g = await now();
    expect(eaters(g, g.events.find((e) => e.id === event)!, g.expenses.find((e) => e.id === id)!).map((x) => x.label)).toEqual(["Wim", "Pit", "Kai"]);
  });
});

describe("Foto lesen", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const GOOD = {
    lesbar: true, lokal: " Zum Anker ", gesamt: 31.4,
    posten: [
      { name: "Bier  0,4", anzahl: 2, zeilenpreis: 9 }, { name: "bier 0,4", anzahl: 1, zeilenpreis: 4.5 }, { name: "Bier 0,4", anzahl: 1, zeilenpreis: 5 },
      { name: "Suppe", anzahl: 0, zeilenpreis: 12.9 }, { name: "Rabatt", anzahl: 1, zeilenpreis: -2 }, { name: "", anzahl: 1, zeilenpreis: 3 },
    ],
  };
  const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("fasst gleiche Zeilen mit gleichem Stückpreis zusammen und verwirft Unbrauchbares", () => {
    expect(parseAnswer(GOOD)).toEqual({
      title: "Zum Anker", total: 3140,
      items: [{ title: "Bier 0,4", qty: 3, cents: 1350 }, { title: "Bier 0,4", qty: 1, cents: 500 }, { title: "Suppe", qty: 1, cents: 1290 }],
    });
  });

  it.each([
    [{ lesbar: false, lokal: "", gesamt: 0, posten: [] }, "unlesbar"],
    [{ posten: "kaputt" }, "unlesbar"],
    ["Text", "antwort"],
    [null, "antwort"],
  ])("unbrauchbare Antwort %#", (body, reason) => expect(() => parseAnswer(body)).toThrow(new ReadError(reason)));

  const ACCESS = { base: "https://n8n.example/webhook/", token: "t" };
  it("erkennt das Format am Inhalt", async () => {
    expect(photoType(JPEG)).toBe("image/jpeg");
    expect(photoType(new TextEncoder().encode("<svg onload=x>"))).toBeNull();
    const call = reply(GOOD);
    await expect(readPhoto(new Uint8Array([1, 2, 3]), ACCESS, call)).rejects.toThrow("format");
    expect(call).not.toHaveBeenCalled();
  });

  it("schickt Bild und Token nur an den eigenen Ablauf und nennt bei Fehlern nur Status und Kennung", async () => {
    const call = reply(GOOD) as ReturnType<typeof vi.fn<typeof fetch>>;
    expect((await readPhoto(JPEG, ACCESS, call)).items).toHaveLength(3);
    const [url, init] = call.mock.calls[0];
    expect(url).toBe("https://n8n.example/webhook/rechnung-lesen");
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "x-ohana-token": "t" } });
    expect(JSON.parse(String(init!.body))).toEqual({ bild: Buffer.from(JPEG).toString("base64"), typ: "image/jpeg" });
    await expect(readPhoto(JPEG, ACCESS, reply({ fehler: "refusal" }, 502))).rejects.toThrow(/^http-502:refusal$/);
    await expect(readPhoto(JPEG, ACCESS, reply({ fehler: "Geheimer Text", message: "geheim" }, 403))).rejects.toThrow(/^http-403$/);
    await expect(readPhoto(JPEG, ACCESS, vi.fn(async () => { throw new Error("geheim"); }))).rejects.toThrow(/^netz$/);
  });

  it.each([{ base: undefined, token: "t" }, { base: "https://x", token: "" }, { base: "http://x", token: "t" }])("ohne vollständige Einrichtung geht nichts raus %#", async (access) => {
    const call = reply(GOOD);
    await expect(readPhoto(JPEG, access, call)).rejects.toThrow("einrichtung");
    expect(call).not.toHaveBeenCalled();
  });

  it("liest nur für freigeschaltete Personen und nur Fotos in erlaubter Größe; im Log steht nur der Grund", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(reply(GOOD));
    const read = (user: string | null, photo?: Blob) => {
      session.user = user;
      const f = new FormData();
      if (photo) f.set("photo", photo, "x.jpg");
      return A.readReceiptAction(f);
    };
    const photo = new Blob([JPEG]);
    await expect(read(null, photo)).rejects.toMatchObject({ to: "/login" });
    vi.stubEnv("N8N_BASE_URL", ACCESS.base);
    vi.stubEnv("N8N_TOKEN", "t");
    expect(await read("fremd", photo)).toEqual({ ok: false, message: ERROR_TEXT.KEIN_ZUGANG });
    expect(await read("test-pit")).toMatchObject({ ok: false });
    expect(await read("test-pit", new Blob([new Uint8Array(MAX_PHOTO_BYTES + 1)]))).toMatchObject({ ok: false, message: "Das Foto ist zu groß." });
    expect(fetched).not.toHaveBeenCalled();
    expect(await read("test-pit", photo)).toMatchObject({ ok: true, receipt: { total: 3140 } });
    vi.stubEnv("N8N_TOKEN", "");
    expect(await read("test-pit", photo)).toMatchObject({ ok: false });
    expect(log.mock.calls).toEqual([["[rechnung-lesen] fehlgeschlagen: grund=einrichtung"]]);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
});
