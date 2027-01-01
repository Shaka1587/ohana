"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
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

  const [asking, setAsking] = useState<FormData | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const questionId = useId();
  const send = (form: FormData) => startTransition(() => dispatch(form));

  useEffect(() => {
    if (asking) dialog.current?.showModal();
  }, [asking]);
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
        if (pending) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const form = new FormData(event.currentTarget, submitter);
        if (question) setAsking(form);
        else send(form);
      }}
    >
      <fieldset disabled={pending}>{children}</fieldset>
      {question && asking ? (
        // Eigene Rückfrage statt window.confirm: In eingebetteten Browsern anderer Apps erscheint das nicht und gilt als „Nein“.
        <dialog ref={dialog} aria-labelledby={questionId} onClose={() => setAsking(null)}>
          <p id={questionId}>{question}</p>
          <div className="actions">
            <button type="button" onClick={() => dialog.current?.close()}>
              Nein
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                dialog.current?.close();
                send(asking);
              }}
            >
              Ja
            </button>
          </div>
        </dialog>
      ) : null}
      {state && !state.ok ? (
        <p className="error" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
