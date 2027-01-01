/**
 * Ablauf der beiden Login-Schritte ohne React und ohne direkten SDK-Import.
 * Die Server-Actions in app/login rufen nur diese Funktionen auf.
 * Schlägt ein Schritt fehl, wird genau eine Zeile geloggt (Schritt, Code, Status);
 * die Antwort an die Person bleibt neutral (verrät nicht, ob die Adresse existiert).
 */
import { stateAfterFailedSignIn, stateAfterSendCode, type LoginState } from "./login-flow";
import { authFailureLine, consoleErrorLogger, type ErrorLogger } from "./log";
import type { OtpAuthApi } from "./otp";

/** Schritt 1: Code anfordern. */
export async function requestCode(api: OtpAuthApi, email: string, log: ErrorLogger = consoleErrorLogger): Promise<LoginState> {
  const { error } = await api.sendSignInCode(email);
  if (error) log(authFailureLine("send-code", error));
  return stateAfterSendCode(email, error);
}

/** Schritt 2: mit Code anmelden. Erfolg → null (der Aufrufer leitet weiter). */
export async function signInWithCode(
  api: OtpAuthApi,
  email: string,
  otp: string,
  log: ErrorLogger = consoleErrorLogger,
): Promise<LoginState | null> {
  const { error } = await api.signInWithCode(email, otp);
  if (!error) return null;
  log(authFailureLine("sign-in", error));
  return stateAfterFailedSignIn(email, error);
}
