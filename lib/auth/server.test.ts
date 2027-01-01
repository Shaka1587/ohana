import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createNeonAuth = vi.fn((_config: unknown) => ({ marker: "auth" }));
vi.mock("@neon/auth/next/server", () => ({ createNeonAuth }));

const SECRET = "x".repeat(32); // synthetisch

describe("getAuth: Prüfung beim ersten Zugriff", () => {
  const saved = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    createNeonAuth.mockClear();
    process.env.DATABASE_PASSWORD = SECRET;
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it("gültige https-Adresse → Auth startet", async () => {
    process.env.NEON_AUTH_BASE_URL = "https://ep-beispiel.neonauth.example.invalid/neondb/auth";
    const { getAuth } = await import("./server");
    expect(getAuth()).toEqual({ marker: "auth" });
    expect(createNeonAuth).toHaveBeenCalledTimes(1);
  });

  it("Datenbankadresse → Fehler ohne Wert, SDK wird nie damit aufgerufen", async () => {
    process.env.NEON_AUTH_BASE_URL = "postgresql://user:geheim@host/db";
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getAuth } = await import("./server");
    let message = "";
    try {
      getAuth();
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("NEON_AUTH_BASE_URL");
    expect(message).not.toContain("geheim");
    expect(message).not.toContain("host");
    expect(createNeonAuth).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("http → Fehler", async () => {
    process.env.NEON_AUTH_BASE_URL = "http://ep-beispiel.neonauth.example.invalid/neondb/auth";
    const { getAuth } = await import("./server");
    expect(() => getAuth()).toThrow("NEON_AUTH_BASE_URL");
    expect(createNeonAuth).not.toHaveBeenCalled();
  });
});

describe("getSessionUserId: Fehler beim Prüfen der Session", () => {
  const saved = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env.DATABASE_PASSWORD = SECRET;
    process.env.NEON_AUTH_BASE_URL = "https://ep-beispiel.neonauth.example.invalid/neondb/auth";
  });

  afterEach(() => {
    process.env = { ...saved };
    createNeonAuth.mockImplementation((_config: unknown) => ({ marker: "auth" }));
  });

  function withGetSession(getSession: () => Promise<unknown>) {
    createNeonAuth.mockImplementation((_config: unknown) => ({ marker: "auth", getSession }) as never);
  }

  it("gültige Session → User-ID", async () => {
    withGetSession(async () => ({ data: { user: { id: "user-a" } } }));
    const { getSessionUserId } = await import("./server");
    const log = vi.fn();
    expect(await getSessionUserId(log)).toBe("user-a");
    expect(log).not.toHaveBeenCalled();
  });

  it("SDK will in der Seite ein Cookie setzen → null statt Absturz, Logzeile ohne SDK-Meldung", async () => {
    withGetSession(async () => {
      throw new Error("Cookies can only be modified in a Server Action or Route Handler. geheim");
    });
    const { getSessionUserId } = await import("./server");
    const log = vi.fn();
    expect(await getSessionUserId(log)).toBeNull();
    expect(log).toHaveBeenCalledWith("[auth] session fehlgeschlagen: code=COOKIE_WRITE_IN_PAGE status=-");
    expect(log.mock.calls[0][0]).not.toContain("geheim");
  });

  it("anderer Fehler beim Prüfen → null (kein Zugriff), Logzeile UNERWARTET", async () => {
    withGetSession(async () => {
      throw new Error("irgendwas mit user@example.invalid");
    });
    const { getSessionUserId } = await import("./server");
    const log = vi.fn();
    expect(await getSessionUserId(log)).toBeNull();
    expect(log).toHaveBeenCalledWith("[auth] session fehlgeschlagen: code=UNERWARTET status=-");
    expect(log.mock.calls[0][0]).not.toContain("example.invalid");
  });

  it("interne Next.js-Signale (z. B. redirect) werden weitergeworfen", async () => {
    const signal = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
    withGetSession(async () => {
      throw signal;
    });
    const { getSessionUserId } = await import("./server");
    await expect(getSessionUserId(vi.fn())).rejects.toBe(signal);
  });

  it("Konfigurationsfehler wird weiter geworfen, nicht als „ausgeloggt“ verschluckt", async () => {
    process.env.NEON_AUTH_BASE_URL = "http://ep-beispiel.neonauth.example.invalid/neondb/auth";
    const { getSessionUserId } = await import("./server");
    await expect(getSessionUserId(vi.fn())).rejects.toThrow("NEON_AUTH_BASE_URL");
  });
});
