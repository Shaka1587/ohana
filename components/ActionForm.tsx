"use client";

import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";
import type { ActionResult } from "../app/actions";

type Props = {
  action: (form: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  /** Rückfrage vor dem Absenden (Löschen und Ähnliches). */
  confirm?: string;
  /** Felder nach Erfolg leeren (Formulare zum Hinzufügen). */
  resetOnOk?: boolean;
};

/**
 * Formular mit Fehlersatz. Abgeschickt wird von Hand statt über `action`, weil React 19 die Felder sonst
 * auch nach einem Fehler leert und man alles neu tippen müsste.
 */
export function ActionForm({ action, children, className, confirm: question, resetOnOk }: Props) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, dispatch, pending] = useActionState(async (_: ActionResult | null, form: FormData) => action(form), null);

  useEffect(() => {
    if (state?.ok && resetOnOk) ref.current?.reset();
  }, [state, resetOnOk]);

  return (
    <form
      ref={ref}
      className={className}
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || (question && !window.confirm(question))) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const form = new FormData(event.currentTarget, submitter);
        startTransition(() => dispatch(form));
      }}
    >
      <fieldset disabled={pending}>{children}</fieldset>
      {state && !state.ok ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
