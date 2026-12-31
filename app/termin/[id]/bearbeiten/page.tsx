import { trashEventAction } from "../../../actions";
import { ActionForm } from "../../../../components/ActionForm";
import { EventForm } from "../../../../components/EventForm";
import { Shell } from "../../../../components/Shell";
import { todayBerlin } from "../../../../lib/dates";
import { getEvent } from "../event";

export default async function EditEvent({ params }: { params: Promise<{ id: string }> }) {
  const { g, event } = await getEvent(params);
  return (
    <Shell g={g} tab="termine" title="Event ändern" back={`/termin/${event.id}`}>
      <section className="card">
        <EventForm
          event={event}
          options={g.options.filter((o) => o.eventId === event.id)}
          chosen={g.eventPeople.filter((x) => x.eventId === event.id).map((x) => x.personId)}
          families={g.families}
          persons={g.persons}
          today={todayBerlin()}
        />
      </section>
      <ActionForm action={trashEventAction} confirm={`„${event.title}“ löschen? 30 Tage lang lässt es sich im Verlauf wiederherstellen.`}>
        <input type="hidden" name="id" value={event.id} />
        <button className="quiet danger">Event löschen</button>
      </ActionForm>
    </Shell>
  );
}
