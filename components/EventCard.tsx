import Link from "next/link";
import { formatShort } from "../lib/dates";
import type { EventItem, Group } from "../lib/model";
import { AUDIENCE_LABEL, attendance, comingLabel, isInvited, isPolling, openItems, optionsOf } from "../lib/view";

export function EventCard({ g, event, past = false }: { g: Group; event: EventItem; past?: boolean }) {
  const a = attendance(g, event);
  const polling = isPolling(g, event);
  const items = openItems(g, event);
  const unanswered = a.waiting.filter((p) => p.familyId === g.me.familyId);
  const voted = optionsOf(g, event.id).some((o) => o.votes.some((v) => v.personId === g.me.id));
  return (
    <Link href={`/termin/${event.id}`} className="card event">
      <span className="when">{event.day ? formatShort(event.day, event.time) : polling ? "Termin gesucht" : "Termin offen"}</span>
      <h2>{event.title}</h2>
      {event.place ? <p>{event.place}</p> : null}
      <p className="hint">
        {comingLabel(a)}
        {event.audience !== "alle" ? ` · ${AUDIENCE_LABEL[event.audience]}` : ""}
      </p>
      {!past && items.length ? <p className="open">Offen: {items.join(", ")}</p> : null}
      {!past && polling && !voted && isInvited(g, event, g.me) ? <span className="badge ask">Bitte abstimmen</span> : null}
      {!past && !polling && unanswered.length ? <span className="badge ask">Antwort fehlt: {unanswered.map((p) => p.name).join(", ")}</span> : null}
    </Link>
  );
}
