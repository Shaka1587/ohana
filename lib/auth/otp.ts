/**
 * Schmaler, getypter Zugriff auf die E-Mail-Code-Methoden des Neon-Auth-Server-SDK.
 *
 * Hintergrund: In @neon/auth 0.8.2 existieren `auth.emailOtp.sendVerificationOtp` und
 * `auth.signIn.emailOtp` zur Laufzeit und laut Doku (Next.js Server SDK Reference), fehlen aber
 * in den mitgelieferten TypeScript-Typen (die Plugin-Typen von better-auth werden nicht übernommen).
 * Statt `any` prüft dieser Adapter zur Laufzeit, dass die Methoden vorhanden sind.
 * Entfernen, sobald das SDK die Methoden korrekt typisiert.
 */

export type AuthCallResult = {
  data: unknown;
  error: { message?: string; status?: number; code?: string } | null;
};

export interface OtpAuthApi {
  sendSignInCode(email: string): Promise<AuthCallResult>;
  signInWithCode(email: string, otp: string): Promise<AuthCallResult>;
}

type AnyFn = (body: Record<string, unknown>) => Promise<unknown>;

function method(owner: unknown, group: string, name: string): AnyFn {
  const container = typeof owner === "object" && owner !== null ? (owner as Record<string, unknown>)[group] : undefined;
  const fn =
    (typeof container === "object" || typeof container === "function") && container !== null
      ? (container as Record<string, unknown>)[name]
      : undefined;
  if (typeof fn !== "function") throw new Error(`Neon-Auth-SDK: Methode ${group}.${name} fehlt`);
  return (body) => (fn as AnyFn).call(container, body);
}

function toResult(raw: unknown): AuthCallResult {
  if (typeof raw !== "object" || raw === null) return { data: null, error: { message: "Unerwartete Antwort" } };
  const { data, error } = raw as { data?: unknown; error?: unknown };
  if (error === null || error === undefined) return { data: data ?? null, error: null };
  const e = typeof error === "object" ? (error as Record<string, unknown>) : {};
  return {
    data: null,
    error: {
      message: typeof e.message === "string" ? e.message : undefined,
      status: typeof e.status === "number" ? e.status : undefined,
      code: typeof e.code === "string" ? e.code : undefined,
    },
  };
}

export function otpApi(auth: unknown): OtpAuthApi {
  const send = method(auth, "emailOtp", "sendVerificationOtp");
  const signIn = method(auth, "signIn", "emailOtp");
  return {
    sendSignInCode: async (email) => toResult(await send({ email, type: "sign-in" })),
    signInWithCode: async (email, otp) => toResult(await signIn({ email, otp })),
  };
}
