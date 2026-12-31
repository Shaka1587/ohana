import { notFound } from "next/navigation";
import { trashExpenseAction } from "../../../../actions";
import { ActionForm } from "../../../../../components/ActionForm";
import { Shell } from "../../../../../components/Shell";
import { getEvent } from "../../event";
import { ExpenseFormFor } from "../expense-page";

export default async function EditExpense({ params }: { params: Promise<{ id: string; ausgabe: string }> }) {
  const { g, event } = await getEvent(params);
  const { ausgabe } = await params;
  const expense = g.expenses.find((e) => e.id === ausgabe && e.eventId === event.id && !e.deletedAt);
  if (!expense) notFound();
  return (
    <Shell g={g} tab="termine" title="Ausgabe ändern" back={`/termin/${event.id}`}>
      <section className="card">
        <ExpenseFormFor g={g} event={event} expense={expense} />
      </section>
      <ActionForm action={trashExpenseAction} confirm={`„${expense.title}“ löschen?`}>
        <input type="hidden" name="id" value={expense.id} />
        <button className="quiet danger">Ausgabe löschen</button>
      </ActionForm>
    </Shell>
  );
}
