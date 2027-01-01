import { EventForm } from "../../components/EventForm";
import { Shell } from "../../components/Shell";
import { todayBerlin } from "../../lib/dates";
import { getContext } from "../../lib/page";

export default async function NewEvent() {
  const { g } = await getContext();
  return (
    <Shell g={g} tab="termine" title="Neues Event" back="/">
      <section className="card">
        <EventForm families={g.families} persons={g.persons} today={todayBerlin()} />
      </section>
    </Shell>
  );
}
