/**
 * Regeln für den Login per E-Mail-Code, ohne React und ohne SDK-Aufrufe.
 * Grundsatz: Keine Antwort darf verraten, ob eine Mailadresse ein Konto hat.
 */

export type LoginState =
  | { step: "email"; message?: string }
  | { step: "code"; email: string; message?: string };

export const MESSAGES = {
  invalidEmail: "Bitte eine gültige Mailadresse eingeben.",
  codeSent: "Falls zu dieser Adresse ein Konto besteht, wurde ein Code per Mail verschickt.",
  invalidCode: "Der Code ist ungültig oder abgelaufen. Bitte erneut versuchen oder einen neuen Code anfordern.",
  tryLater: "Die Anmeldung ist gerade nicht möglich. Bitte später erneut versuchen.",
} as const;

/** Fehlerform des Neon-Auth-Server-SDK (nur die hier genutzten Felder). */
export type AuthCallError = { code?: string; status?: number } | null | undefined;

const MAX_EMAIL_LENGTH = 254;

/** Normalisiert eine Mailadresse aus dem Formular oder liefert null bei offensichtlich ungültiger Eingabe. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** Code aus dem Formular: Leerzeichen entfernen, nur Ziffern/Buchstaben, sinnvolle Länge. */
export function normalizeOtp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const otp = raw.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9]{4,12}$/.test(otp)) return null;
  return otp;
}

/** Technische Störung (Auth-Server nicht erreichbar, Serverfehler, Rate-Limit), unabhängig von der Adresse. */
export function isTechnicalFailure(error: AuthCallError): boolean {
  if (!error) return false;
  if (typeof error.code === "string" && (error.code.startsWith("NETWORK_") || error.code === "INTERNAL_ERROR")) return true;
  return typeof error.status === "number" && (error.status === 429 || error.status >= 500);
}

/**
 * Zustand nach „Code anfordern“. Bekannte und unbekannte Adresse führen zur selben Antwort;
 * nur technische Störungen, die nichts über die Adresse aussagen, werden gemeldet.
 */
export function stateAfterSendCode(email: string, error: AuthCallError): LoginState {
  if (isTechnicalFailure(error)) return { step: "email", message: MESSAGES.tryLater };
  return { step: "code", email, message: MESSAGES.codeSent };
}

/** Zustand nach fehlgeschlagener Code-Eingabe (Erfolg führt per Redirect weg). */
export function stateAfterFailedSignIn(email: string, error: AuthCallError): LoginState {
  if (isTechnicalFailure(error)) return { step: "code", email, message: MESSAGES.tryLater };
  return { step: "code", email, message: MESSAGES.invalidCode };
}
