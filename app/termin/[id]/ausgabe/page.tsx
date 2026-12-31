import { Shell } from "../../../../components/Shell";
import { getEvent } from "../event";
import { ExpenseFormFor } from "./expense-page";

export default async function NewExpense({ params }: { params: Promise<{ id: string }> }) {
  const { g, event } = await getEvent(params);
  return (
    <Shell g={g} tab="termine" title="Neue Ausgabe" back={`/termin/${event.id}`}>
      <section className="card">
        <ExpenseFormFor g={g} event={event} />
      </section>
    </Shell>
  );
}
