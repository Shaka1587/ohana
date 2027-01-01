import { createHmac } from "node:crypto";
import { createNeonAuth } from "@neon/auth/next/server";
import { unstable_rethrow } from "next/navigation";
import { checkAuthBaseUrl } from "../env";
import { authFailureLine, consoleErrorLogger, type ErrorLogger } from "./log";

type NeonAuth = ReturnType<typeof createNeonAuth>;

let instance: NeonAuth | null = null;

/**
 * Neon-Auth-Instanz (Server-SDK). Wird beim ersten Aufruf aus den Umgebungsvariablen
 * NEON_AUTH_BASE_URL und DATABASE_PASSWORD angelegt, damit Build und Tests ohne sie laufen.
 * NEON_AUTH_BASE_URL wird vorher geprüft (https:), damit eine verwechselte Variable
 * nie an das SDK gelangt (das SDK hatte eine Datenbankadresse samt Passwort ins Log geschrieben).
 * Session-Dauer und Cookie-Optionen: SDK-Standard.
 */
export function getAuth(): NeonAuth {
  if (instance) return instance;
  const baseUrl = checkAuthBaseUrl(process.env.NEON_AUTH_BASE_URL);
  const secret = cookieSecret(process.env.DATABASE_PASSWORD);
  instance = createNeonAuth({ baseUrl, cookies: { secret } });
  return instance;
}

/**
 * Schlüssel für die signierten Session-Cookies, abgeleitet aus dem Datenbankpasswort (HMAC-SHA256, eigener Zweck).
 * Spart David ein zweites Geheimnis je Umgebung. Ein neues Datenbankpasswort meldet alle ab.
 */
export function cookieSecret(password: string | undefined): string {
  if (!password || password.trim() === "") throw new Error("Umgebungsvariable DATABASE_PASSWORD fehlt");
  return createHmac("sha256", password.trim()).update("ohana/session-cookie/v1").digest("hex");
}

/** Erkennt den Next.js-Fehler „Cookies can only be modified in a Server Action or Route Handler“. */
export function isCookieWriteInPage(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Cookies can only be modified");
}

/**
 * User-ID der eingeloggten Person aus der serverseitig geprüften Session, sonst null.
 *
 * Ist die Session abgelaufen oder wird sie erneuert, schickt Neon Auth neue Cookies mit. Das SDK
 * versucht sie zu setzen; in einer Seite (Server Component) verbietet Next.js das und wirft.
 * Ohne Abfangen stürzte /login dann ab und man kam nicht mehr hinein.
 * Daher: jeder Fehler beim Prüfen der Session gilt als „nicht eingeloggt“ (sicher: kein Zugriff),
 * mit einer Logzeile ohne SDK-Meldung. Die Cookies selbst setzt bereits proxy.ts (Middleware).
 * Fehler in der Konfiguration (getAuth) und interne Next.js-Signale werden weiter geworfen.
 */
export async function getSessionUserId(log: ErrorLogger = consoleErrorLogger): Promise<string | null> {
  const auth = getAuth();
  let data: Awaited<ReturnType<NeonAuth["getSession"]>>["data"];
  try {
    ({ data } = await auth.getSession());
  } catch (error) {
    unstable_rethrow(error);
    log(authFailureLine("session", { code: isCookieWriteInPage(error) ? "COOKIE_WRITE_IN_PAGE" : "UNERWARTET" }));
    return null;
  }
  const id = data?.user?.id;
  return typeof id === "string" && id !== "" ? id : null;
}
