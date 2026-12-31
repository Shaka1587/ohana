/**
 * Logzeile für fehlgeschlagene Login-Schritte.
 * Enthält nur Schritt, Fehlercode und HTTP-Status – nie Mailadresse, Code oder die Fehlermeldung
 * des SDK (die könnte Eingaben enthalten).
 */

export type AuthStep = "send-code" | "sign-in" | "session";

export type LoggableAuthError = { code?: string; status?: number };

/** Fehlercodes des SDK haben die Form INVALID_ORIGIN; alles andere wird nicht übernommen. */
const CODE_FORMAT = /^[A-Z0-9_]{1,64}$/;

export function authFailureLine(step: AuthStep, error: LoggableAuthError): string {
  const code = error.code === undefined ? "-" : CODE_FORMAT.test(error.code) ? error.code : "UNERWARTET";
  const status = typeof error.status === "number" && Number.isInteger(error.status) ? String(error.status) : "-";
  return `[auth] ${step} fehlgeschlagen: code=${code} status=${status}`;
}

export type ErrorLogger = (line: string) => void;

export const consoleErrorLogger: ErrorLogger = (line) => console.error(line);
