import { describe, expect, it } from "vitest";
import { checkAuthBaseUrl } from "./env";

// Nur synthetische Werte, keine echten Adressen oder Zugangsdaten.
const VALID = "https://ep-beispiel.neonauth.example.invalid/neondb/auth";

function messageOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  throw new Error("Erwarteter Fehler blieb aus");
}

describe("checkAuthBaseUrl", () => {
  it("gültiger https-URL wird unverändert zurückgegeben", () => {
    expect(checkAuthBaseUrl(VALID)).toBe(VALID);
  });

  it("Datenbankadresse statt Auth-URL → Fehler ohne Wert, Passwort oder Host", () => {
    const value = "postgresql://user:geheim@host/db";
    const message = messageOf(() => checkAuthBaseUrl(value));
    expect(message).toContain("NEON_AUTH_BASE_URL");
    expect(message).toContain("https://");
    expect(message).not.toContain("geheim");
    expect(message).not.toContain("host");
    expect(message).not.toContain("user");
    expect(message).not.toContain("postgresql");
  });

  it.each([
    ["ohne Protokoll", "ep-beispiel.neonauth.example.invalid/neondb/auth"],
    ["http statt https (Referenz Nr. 3)", "http://ep-beispiel.neonauth.example.invalid/neondb/auth"],
    ["anderes Protokoll", "ftp://ep-beispiel.neonauth.example.invalid/neondb/auth"],
  ])("%s → Fehler ohne Wert", (_fall, value) => {
    const message = messageOf(() => checkAuthBaseUrl(value));
    expect(message).toContain("NEON_AUTH_BASE_URL");
    expect(message).toContain("https://");
    expect(message).not.toContain("ep-beispiel");
    expect(message).not.toContain("example");
  });

  it("fehlender Wert → Fehler mit Variablennamen", () => {
    expect(() => checkAuthBaseUrl(undefined)).toThrow("NEON_AUTH_BASE_URL fehlt");
    expect(() => checkAuthBaseUrl("")).toThrow("NEON_AUTH_BASE_URL fehlt");
  });
});
