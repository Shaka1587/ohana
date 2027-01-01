import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/auth/server", () => ({ getAuth: () => ({}) }));

import { safeNextPath } from "../lib/auth/redirect";
import { buildDatabaseUrl } from "../lib/db";
import { berlinToUtc, formatLong, isDay, proposeDays, todayBerlin } from "../lib/dates";
import { errorLine, errorText } from "../lib/errors";
import { eventToIcs } from "../lib/ics";
import type { EventItem, Family } from "../lib/model";
import { formatSigned, parseEuro } from "../lib/money";
import { planPayments, splitPerPerson, type Debt } from "../lib/split";
import { config } from "../proxy";

describe("Beträge", () => {
  it.each([["12", 1200], ["12,5", 1250], ["12.50", 1250], ["1.234,56 €", 123456], ["1.234", 123400], ["0,01", 1], ["100000", 10000000]])("%s", (raw, cents) =>
    expect(parseEuro(raw)).toBe(cents));
  it.each(["", "0", "-5", "12,345", "1.23.4", "abc", "100000,01", "1e3", null])("%s ist ungültig", (raw) => expect(parseEuro(raw)).toBeNull());
  it("Vorzeichen", () => expect([formatSigned(-8134), formatSigned(0), formatSigned(5)]).toEqual(["−81,34\u00a0€", "0,00\u00a0€", "+0,05\u00a0€"]));
});

describe("Aufteilen und Ausgleichen (Zufallsfälle)", () => {
  const families: Family[] = ["a", "b", "c", "d", "e", "f"].map((id, sort) => ({ id, name: id, surname: id, sort }));
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  it("Anteile gehen auf, Salden sind danach 0, höchstens n − 1 Zahlungen", () => {
    for (let run = 0; run < 500; run++) {
      const debts: Debt[] = [];
      for (let i = 0; i < 1 + random(8); i++) {
        const payer = families[random(6)].id;
        const amount = 1 + random(50000);
        const people = Array.from({ length: 1 + random(12) }, () => ({ familyId: families[random(6)].id, kind: random(2) ? ("kind" as const) : ("mann" as const) }));
        const shares = splitPerPerson(amount, people, families);
        expect(shares.reduce((n, s) => n + s.cents, 0)).toBe(amount);
        for (const s of shares) if (s.familyId !== payer) debts.push({ shareId: "", expenseId: "", eventId: "", from: s.familyId, to: payer, cents: s.cents });
      }
      const payments = planPayments(debts, families);
      const net = new Map<string, number>();
      const add = (id: string, c: number) => net.set(id, (net.get(id) ?? 0) + c);
      for (const d of debts) (add(d.from, -d.cents), add(d.to, d.cents));
      const involved = [...net.values()].filter((c) => c !== 0).length;
      for (const p of payments) (add(p.from, p.cents), add(p.to, -p.cents), expect(p.cents).toBeGreaterThan(0));
      expect([...net.values()].every((c) => c === 0)).toBe(true);
      expect(payments.length).toBeLessThanOrEqual(Math.max(0, involved - 1));
    }
  });
});

describe("Datum", () => {
  it("Berliner Zeit im Winter, im Sommer und am Umstellungstag", () => {
    expect(berlinToUtc("2027-01-16", "19:11").toISOString()).toBe("2027-01-16T18:11:00.000Z");
    expect(berlinToUtc("2027-07-10", "18:00").toISOString()).toBe("2027-07-10T16:00:00.000Z");
    expect(berlinToUtc("2027-03-28", "12:00").toISOString()).toBe("2027-03-28T10:00:00.000Z");
    expect(todayBerlin(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(isDay("2027-02-30")).toBe(false);
    expect(formatLong("2027-01-16", "19:11")).toBe("Samstag, 16. Januar 2027 · 19:11 Uhr");
  });
  it("Kalenderdatei: Sonderzeichen geschützt, Zeilen gefaltet, ohne Uhrzeit ganztägig", () => {
    const event = { id: "x", title: "Sitzung, die große", day: "2027-01-16", time: "19:11", place: "Halle; Saal", address: "", meeting: "", note: "a\nb ".repeat(40) } as EventItem;
    const ics = eventToIcs(event, "https://o.example/termin/x")!;
    expect(ics).toContain("DTSTART:20270116T181100Z\r\nDTEND:20270116T211100Z");
    expect(ics).toContain("SUMMARY:Sitzung\\, die große");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    expect(eventToIcs({ ...event, time: null }, "u")).toContain("DTSTART;VALUE=DATE:20270116\r\nDTEND;VALUE=DATE:20270117");
    expect(eventToIcs({ ...event, day: null }, "u")).toBeNull();
  });
});

describe("Sicherheit", () => {
  const id = "0c1f8a52-1111-4222-8333-444455556666";
  it("Weiterleitung nach dem Login nur auf feste Seiten und genau ein Event", () => {
    expect(safeNextPath(`/termin/${id}`)).toBe(`/termin/${id}`);
    expect(safeNextPath("/kasse")).toBe("/kasse");
    for (const bad of ["//evil.example", "https://evil.example", `/termin/${id}/../../x`, `/termin/${id}?a=b`, `/termin/${id}\n`, "/termin/x", null]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
  it("öffentlich sind nur statische Dateien und Symbole", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/", "/kasse", `/termin/${id}`, `/termin/${id}/kalender`, "/icon.png/x", "/verwaltung"]) expect(re.test(path), path).toBe(true);
    for (const path of ["/icon.png", "/apple-icon.png", "/manifest.webmanifest", "/_next/static/a.js"]) expect(re.test(path), path).toBe(false);
  });
  it("Verbindung nur als app_user; Fehler verraten nie Werte", () => {
    expect(buildDatabaseUrl("postgresql://app_user@db.example/neondb?sslmode=require", " p@ss/wort \n")).toBe("postgresql://app_user:p%40ss%2Fwort@db.example/neondb?sslmode=require");
    for (const [url, password] of [["postgresql://neondb_owner@db.example/x", "geheim"], ["https://db.example", "geheim"], ["geheim", "geheim"], [undefined, "geheim"], ["postgresql://app_user@db.example/x", undefined]]) {
      let message = "";
      try {
        buildDatabaseUrl(url, password);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).not.toBe("");
      expect(message).not.toMatch(/geheim|db\.example/);
    }
  });
  it("Logzeilen enthalten nie die Datenbankmeldung", () => {
    const error = Object.assign(new Error("Key (name)=(Tom) already exists"), { code: "23505" });
    expect(errorText(error)).toBeNull();
    expect(errorLine("person", error)).toBe("[person] fehlgeschlagen: code=23505");
  });
});

describe("Terminvorschläge", () => {
  it("überspringen, was nicht passt, auch über Monatsende und Zeitumstellung", () => {
    expect(proposeDays("abends", "2027-01-02", 6)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11"]);
    expect(proposeDays("wochenende", "2027-03-27", 4)).toEqual(["2027-03-27", "2027-03-28", "2027-04-03", "2027-04-04"]);
  });
});
