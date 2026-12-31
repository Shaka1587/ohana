import { restoreAction, signOutAction } from "../actions";
import { ActionForm } from "../../components/ActionForm";
import { ActivityList } from "../../components/ActivityList";
import { Shell } from "../../components/Shell";
import { getContext } from "../../lib/page";
import { loadActivity } from "../../lib/store";

export default async function History() {
  const { db, userId, g } = await getContext();
  const activity = await loadActivity(db, userId, null, 60);
  const alive = new Set(g.events.filter((e) => !e.deletedAt).map((e) => e.id));
  const title = (id: string) => g.events.find((e) => e.id === id)?.title ?? "";
  const trash = [
    ...g.events.filter((e) => e.deletedAt).map((e) => ({ kind: "event", id: e.id, label: e.title, where: "Event" })),
    ...g.tasks.filter((t) => t.deletedAt && alive.has(t.eventId)).map((t) => ({ kind: "task", id: t.id, label: t.title, where: title(t.eventId) })),
    ...g.guests.filter((x) => x.deletedAt && alive.has(x.eventId)).map((x) => ({ kind: "guest", id: x.id, label: x.name, where: title(x.eventId) })),
    ...g.expenses.filter((x) => x.deletedAt && alive.has(x.eventId)).map((x) => ({ kind: "expense", id: x.id, label: x.title, where: title(x.eventId) })),
  ];
  return (
    <Shell g={g} tab="verlauf" title="Was ist passiert?">
      {trash.length ? (
        <details className="fold">
          <summary>Papierkorb ({trash.length})</summary>
          <div className="card">
            <p className="hint">Nach 30 Tagen wird endgültig gelöscht.</p>
            {trash.map((t) => (
              <div key={t.id} className="line">
                <span>
                  {t.label}
                  <small>{t.where}</small>
                </span>
                <ActionForm action={restoreAction}>
                  <input type="hidden" name="kind" value={t.kind} />
                  <input type="hidden" name="id" value={t.id} />
                  <button aria-label={`${t.label} wiederherstellen`}>Zurückholen</button>
                </ActionForm>
              </div>
            ))}
          </div>
        </details>
      ) : null}
      <section className="card">
        <ActivityList g={g} items={activity} withEvent />
      </section>
      <form action={signOutAction}>
        <button className="quiet">Abmelden</button>
      </form>
    </Shell>
  );
}
