"use client";

import { useState } from "react";
import { saveExpenseAction } from "../app/actions";
import type { Expense, Family, Kind, Mode } from "../lib/model";
import { centsToInput } from "../lib/money";
import { ActionForm } from "./ActionForm";

type Someone = { id: string; familyId: string; name: string; kind: Kind | "gast" };
type Props = {
  eventId: string;
  expense?: Expense;
  families: Family[];
  people: Someone[];
  myFamily: string;
  defaultMode: Mode;
  chosenFamilies: string[];
  chosenPeople: string[];
};

const MODES: [Mode, string, string][] = [
  ["familie", "Pro Familie", "Jede Familie zahlt gleich viel."],
  ["person", "Pro Person", "Kinder zählen halb."],
  ["menge", "Nach Anzahl", "Zum Beispiel Karten. Jede Familie nimmt sich ihre Anzahl selbst."],
];

export function ExpenseForm(p: Props) {
  const [mode, setMode] = useState<Mode>(p.expense?.mode ?? p.defaultMode);
  const x = p.expense;
  return (
    <ActionForm action={saveExpenseAction} className="stack">
      <input type="hidden" name="eventId" value={p.eventId} />
      {x ? <input type="hidden" name="id" value={x.id} /> : null}
      <label>
        Wofür?
        <input name="title" defaultValue={x?.title} maxLength={80} required placeholder="Zum Beispiel Karten" />
      </label>
      <label>
        Wer hat bezahlt?
        <select name="payer" defaultValue={x?.payerFamily ?? p.myFamily}>
          {p.families.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="choices">
        <legend>Wie teilen?</legend>
        {MODES.map(([value, label]) => (
          <label key={value} className="chip">
            <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <p className="hint">{MODES.find(([value]) => value === mode)![2]}</p>

      {mode === "menge" ? (
        <>
          <div className="row">
            <label>
              Anzahl
              <input name="qty" inputMode="numeric" defaultValue={x?.qty ?? ""} required />
            </label>
            <label>
              Preis pro Stück (€)
              <input name="unit" inputMode="decimal" defaultValue={x?.unit ? centsToInput(x.unit) : ""} required />
            </label>
          </div>
          {x ? null : (
            <label>
              Davon für die zahlende Familie selbst
              <input name="own" inputMode="numeric" placeholder="0" />
            </label>
          )}
        </>
      ) : (
        <label>
          Betrag (€)
          <input name="amount" inputMode="decimal" defaultValue={x ? centsToInput(x.amount) : ""} required placeholder="0,00" />
        </label>
      )}

      {mode === "familie" ? (
        <fieldset className="choices">
          <legend>Für welche Familien?</legend>
          {p.families.map((f) => (
            <label key={f.id} className="chip">
              <input type="checkbox" name="families" value={f.id} defaultChecked={p.chosenFamilies.includes(f.id)} />
              {f.name}
            </label>
          ))}
        </fieldset>
      ) : null}
      {mode === "person" ? (
        <div className="people">
          {p.families.map((f) => {
            const members = p.people.filter((m) => m.familyId === f.id);
            return members.length === 0 ? null : (
              <fieldset key={f.id} className="choices">
                <legend>{f.name}</legend>
                {members.map((m) => (
                  <label key={m.id} className="chip">
                    <input type="checkbox" name="participants" value={m.id} defaultChecked={p.chosenPeople.includes(m.id)} />
                    {m.name}
                    {m.kind === "kind" ? " ½" : m.kind === "gast" ? " (Gast)" : ""}
                  </label>
                ))}
              </fieldset>
            );
          })}
        </div>
      ) : null}
      <button className="primary">{x ? "Speichern" : "Ausgabe eintragen"}</button>
    </ActionForm>
  );
}
