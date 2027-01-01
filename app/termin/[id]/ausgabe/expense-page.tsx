import { ExpenseForm } from "../../../../components/ExpenseForm";
import type { EventItem, Expense, Group } from "../../../../lib/model";
import { expenseChoices } from "../../../../lib/view";

export function ExpenseFormFor({ g, event, expense }: { g: Group; event: EventItem; expense?: Expense }) {
  return (
    <ExpenseForm
      eventId={event.id}
      expense={expense}
      families={g.families}
      choices={expenseChoices(g, event, expense)}
      items={expense ? g.items.filter((i) => i.expenseId === expense.id) : []}
      myFamily={g.me.familyId}
      defaultMode={event.audience === "maenner" || event.audience === "frauen" ? "person" : "familie"}
    />
  );
}
