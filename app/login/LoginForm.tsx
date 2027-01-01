"use client";

import { useActionState } from "react";
import type { LoginState } from "../../lib/auth/login-flow";
import { requestCodeAction, signInWithCodeAction } from "./actions";

const INITIAL: LoginState = { step: "email" };

/** Zwei Schritte: Mailadresse → Code. Keine anderen Login-Methoden. */
export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(
    async (prev: LoginState, formData: FormData) =>
      formData.get("intent") === "code" ? signInWithCodeAction(prev, formData) : requestCodeAction(prev, formData),
    INITIAL,
  );

  return (
    <form action={action} className="login-form stack">
      <input type="hidden" name="next" value={next} />
      {state.step === "email" ? (
        <>
          <input type="hidden" name="intent" value="email" />
          <label htmlFor="email">Mailadresse</label>
          <input id="email" name="email" type="email" autoComplete="email" inputMode="email" required />
          <button type="submit" className="primary" disabled={pending}>
            Code anfordern
          </button>
        </>
      ) : (
        <>
          <input type="hidden" name="intent" value="code" />
          <input type="hidden" name="email" value={state.email} />
          <p className="hint">Angemeldet wird: {state.email}</p>
          <label htmlFor="otp">Code aus der Mail</label>
          <input
            id="otp"
            name="otp"
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            required
          />
          <button type="submit" className="primary" disabled={pending}>
            Anmelden
          </button>
        </>
      )}
      {state.message ? (
        <p className="notice" role="status" aria-live="polite">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
