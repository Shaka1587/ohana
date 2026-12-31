import { formatStamp } from "../lib/dates";
import type { Activity, Group } from "../lib/model";

export function ActivityList({ g, items, withEvent = false }: { g: Group; items: Activity[]; withEvent?: boolean }) {
  if (items.length === 0) return <p className="hint">Noch nichts passiert.</p>;
  const name = (id: string) => g.persons.find((p) => p.id === id)?.name ?? "?";
  const title = (id: string | null) => g.events.find((e) => e.id === id)?.title;
  return (
    <ul className="activity">
      {items.map((x) => (
        <li key={x.id}>
          <strong>{name(x.personId)}</strong> {x.text}
          <small>
            {formatStamp(x.at)}
            {withEvent && title(x.eventId) ? ` · ${title(x.eventId)}` : ""}
          </small>
        </li>
      ))}
    </ul>
  );
}
