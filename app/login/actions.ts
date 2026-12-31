"use server";

import { redirect } from "next/navigation";
import { getAuth } from "../../lib/auth/server";
import { otpApi } from "../../lib/auth/otp";
import { safeNextPath } from "../../lib/auth/redirect";
import { MESSAGES, normalizeEmail, normalizeOtp, type LoginState } from "../../lib/auth/login-flow";
import { requestCode, signInWithCode } from "../../lib/auth/login-steps";

/** Schritt 1: Code an die Mailadresse schicken lassen (Sign-up ist in Neon gesperrt). */
export async function requestCodeAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(formData.get("email"));
  if (email === null) return { step: "email", message: MESSAGES.invalidEmail };
  return requestCode(otpApi(getAuth()), email);
}

/** Schritt 2: mit Code anmelden; bei Erfolg zurück auf das geprüfte Ziel. */
export async function signInWithCodeAction(prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(formData.get("email"));
  if (email === null) return { step: "email", message: MESSAGES.invalidEmail };
  const otp = normalizeOtp(formData.get("otp"));
  if (otp === null) return { step: "code", email, message: MESSAGES.invalidCode };

  const failed = await signInWithCode(otpApi(getAuth()), email, otp);
  if (failed) return failed;

  redirect(safeNextPath(formData.get("next")));
}
