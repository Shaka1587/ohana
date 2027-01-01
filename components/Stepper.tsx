import type { ReactNode } from "react";
import type { ActionResult } from "../app/actions";
import { ActionForm } from "./ActionForm";

type Props = {
  action: (form: FormData) => Promise<ActionResult>;
  id: string;
  value: number;
  free: number;
  label: string;
  /** Bei Einzelstücken statt Minus und Plus ein Knopf mit diesen Beschriftungen (aus, an). */
  single?: [off: string, on: string];
  /** Anzeige statt der bloßen Zahl, zum Beispiel „1/3“. */
  shown?: string;
  children?: ReactNode;
};

/** Minus, Anzahl, Plus. Bei Einzelstücken ein einfacher Knopf. */
export function Stepper(p: Props) {
  if (p.single) {
    if (p.value === 0 && p.free === 0) return null;
    return (
      <ActionForm action={p.action}>
        <input type="hidden" name="id" value={p.id} />
        {p.children}
        <button name="n" value={p.value ? 0 : 1} className={p.value ? "tick on" : "tick"} aria-pressed={p.value > 0} aria-label={`${p.label}: ${p.single[0]}`}>
          {p.single[p.value ? 1 : 0]}
        </button>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={p.action} className="stepper">
      <input type="hidden" name="id" value={p.id} />
      {p.children}
      <button name="n" value={p.value - 1} disabled={p.value === 0} aria-label={`${p.label}: eins weniger`}>
        −
      </button>
      <output>{p.shown ?? p.value}</output>
      <button name="n" value={p.value + 1} disabled={p.free === 0} aria-label={`${p.label}: eins mehr`}>
        +
      </button>
    </ActionForm>
  );
}
