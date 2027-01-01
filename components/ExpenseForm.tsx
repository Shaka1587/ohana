"use client";

import { useState } from "react";
import { saveExpenseAction } from "../app/actions";
import type { Expense, Family, Mode } from "../lib/model";
import { centsToInput } from "../lib/money";
import type { Candidate, ExpenseChoices } from "../lib/view";
import { ActionForm } from "./ActionForm";

type Props = {
  eventId: string;
  expense?: Expense;
  families: Family[];
  choices: ExpenseChoices;
  myFamily: string;
  defaultMode: Mode;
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

      {mode === "familie" ? <FamilyPicker families={p.families} choices={p.choices} /> : null}
      {mode === "person" ? <PersonPicker families={p.families} choices={p.choices} /> : null}
      <button className="primary">{x ? "Speichern" : "Ausgabe eintragen"}</button>
    </ActionForm>
  );
}

/** Häkchen mit „Alle / Keine“. Eingeklapptes wird mitgeschickt, wenn es angehakt ist. */
function usePicks(initial: string[], shown: string[]) {
  const [picked, setPicked] = useState(() => new Set(initial));
  const all = shown.every((id) => picked.has(id));
  return {
    picked,
    toggle: (id: string) =>
      setPicked((old) => {
        const next = new Set(old);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    allButton:
      shown.length > 1 ? (
        <button type="button" className="quiet" onClick={() => setPicked((old) => new Set(all ? [...old].filter((id) => !shown.includes(id)) : [...old, ...shown]))}>
          {all ? "Keine auswählen" : "Alle auswählen"}
        </button>
      ) : null,
  };
}

function Chip({ name, id, label, picks }: { name: string; id: string; label: string; picks: ReturnType<typeof usePicks> }) {
  return (
    <label className="chip">
      <input type="checkbox" name={name} value={id} checked={picks.picked.has(id)} onChange={() => picks.toggle(id)} />
      {label}
    </label>
  );
}

function FamilyPicker({ families, choices }: { families: Family[]; choices: ExpenseChoices }) {
  const near = new Set([...choices.shown.map((c) => c.familyId), ...choices.chosenFamilies]);
  const far = new Set(choices.more.map((c) => c.familyId));
  const shown = families.filter((f) => near.has(f.id));
  const more = families.filter((f) => !near.has(f.id) && far.has(f.id));
  const picks = usePicks(choices.chosenFamilies, shown.map((f) => f.id));
  const chip = (f: Family) => <Chip key={f.id} name="families" id={f.id} label={f.name} picks={picks} />;
  return (
    <div>
      <fieldset className="choices">
        <legend>Für welche Familien?</legend>
        {shown.map(chip)}
      </fieldset>
      {picks.allButton}
      {more.length ? (
        <details>
          <summary>Ohne Zusage ({more.length})</summary>
          <div className="choices">{more.map(chip)}</div>
        </details>
      ) : null}
    </div>
  );
}

function PersonPicker({ families, choices }: { families: Family[]; choices: ExpenseChoices }) {
  const { shown, more } = choices;
  const picks = usePicks(choices.chosenPeople, shown.map((c) => c.id));
  const half = (c: Candidate) => (c.kind === "kind" ? " ½" : "");
  const chip = (c: Candidate) => <Chip key={c.id} name="participants" id={c.id} label={c.label + half(c)} picks={picks} />;
  const groups = families.map((f) => ({ f, members: shown.filter((c) => c.familyId === f.id) })).filter((x) => x.members.length > 0);
  // Je Familie nur eine Person (Herrenabend): eine einzige Reihe statt sechs Überschriften.
  const flat = groups.every((x) => x.members.length === 1);
  return (
    <div className="people">
      {flat ? (
        <fieldset className="choices">
          <legend>Für wen?</legend>
          {shown.map(chip)}
        </fieldset>
      ) : (
        groups.map(({ f, members }) => (
          <fieldset key={f.id} className="choices">
            <legend>{f.name}</legend>
            {members.map((c) => (
              <Chip key={c.id} name="participants" id={c.id} label={(c.kind === "gast" ? c.label : c.name) + half(c)} picks={picks} />
            ))}
          </fieldset>
        ))
      )}
      <div>
        {picks.allButton}
        {more.length ? (
          <details>
            <summary>Ohne Zusage ({more.length})</summary>
            <div className="choices">{more.map(chip)}</div>
          </details>
        ) : null}
      </div>
    </div>
  );
}
