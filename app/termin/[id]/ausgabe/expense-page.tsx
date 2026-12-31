import { ExpenseForm } from "../../../../components/ExpenseForm";
import type { EventItem, Expense, Group } from "../../../../lib/model";
import { attendance, invited } from "../../../../lib/view";

/** Vorauswahl: wer zugesagt hat; ohne Zusagen alle, für die das Event ist. */
export function ExpenseFormFor({ g, event, expense }: { g: Group; event: EventItem; expense?: Expense }) {
  const a = attendance(g, event);
  const guests = a.guests.map((x) => ({ id: x.id, familyId: x.familyId, name: x.name, kind: "gast" as const }));
  const anyone = a.coming.length + guests.length > 0;
  const coming = [...(anyone ? a.coming : invited(g, event)), ...guests];
  const shares = expense ? g.shares.filter((s) => s.expenseId === expense.id) : [];
  const people = [
    ...g.persons.filter((p) => !p.removed || expense?.participants.includes(p.id)),
    // Auch entfernte Gäste, solange die Ausgabe nach ihnen aufgeteilt ist: Abwählen ist eine bewusste Entscheidung.
    ...g.guests
      .filter((x) => x.eventId === event.id && (!x.deletedAt || expense?.participants.includes(x.id)))
      .map((x) => ({ id: x.id, familyId: x.familyId, name: x.name, kind: "gast" as const })),
  ].map(({ id, familyId, name, kind }) => ({ id, familyId, name, kind }));
  return (
    <ExpenseForm
      eventId={event.id}
      expense={expense}
      families={g.families}
      people={people}
      myFamily={g.me.familyId}
      defaultMode={event.audience === "maenner" || event.audience === "frauen" ? "person" : "familie"}
      chosenFamilies={expense?.mode === "familie" ? shares.map((s) => s.familyId) : [...new Set(coming.map((p) => p.familyId))]}
      chosenPeople={expense?.mode === "person" ? expense.participants : coming.map((p) => p.id)}
    />
  );
}
