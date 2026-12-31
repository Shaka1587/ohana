"use client";

import { useState } from "react";

/** Öffnet das Teilen-Menü des Handys; ohne Teilen-Funktion landet der Text in der Zwischenablage. */
export function ShareButton({ text }: { text: string }) {
  const [hint, setHint] = useState("");
  return (
    <>
      <button
        type="button"
        className="primary"
        onClick={async () => {
          setHint("");
          try {
            if (typeof navigator.share === "function") await navigator.share({ text });
            else {
              await navigator.clipboard.writeText(text);
              setHint("Text kopiert.");
            }
          } catch (error) {
            // Abbrechen im Teilen-Menü ist kein Fehler.
            if ((error as DOMException)?.name !== "AbortError") setHint("Teilen hat nicht geklappt.");
          }
        }}
      >
        Stand teilen
      </button>
      <span role="status" className="hint">
        {hint}
      </span>
    </>
  );
}
