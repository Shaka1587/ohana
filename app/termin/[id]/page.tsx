import { headers } from "next/headers";
import Link from "next/link";
import {
  addGuestAction,
  addTaskAction,
  claimTaskAction,
  fixDateAction,
  markShareAction,
  removeGuestAction,
  respondAction,
  setQuantityAction,
  trashTaskAction,
  voteAction,
} from "../../actions";
import { ActionForm } from "../../../components/ActionForm";
import { ActivityList } from "../../../components/ActivityList";
import { Settlement } from "../../../components/Settlement";
import { ShareButton } from "../../../components/ShareButton";
import { Shell } from "../../../components/Shell";
import { Stepper } from "../../../components/Stepper";
import { formatLong, formatShort } from "../../../lib/dates";
import type { EventItem, Expense, Group, Person } from "../../../lib/model";
import { formatEuro } from "../../../lib/money";
import { receiptSummary } from "../../../lib/receipt";
import { openQuantity, shareState } from "../../../lib/split";
import { loadActivity } from "../../../lib/store";
import { AUDIENCE_LABEL, attendance, comingLabel, familyPeople, invited, isInvited, isPolling, mayManage, optionsOf, personLabel, shareText, tasksOf } from "../../../lib/view";
import { getEvent } from "./event";

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, userId, g, event } = await getEvent(params);
  const activity = await loadActivity(db, userId, event.id, 20);
  const h = await headers();
  const url = `https://${h.get("host") ?? ""}/termin/${event.id}`;

  return (
    <Shell g={g} tab="termine" title={event.title} back="/">
      <section className="card">
        <p className="when">{event.day ? formatLong(event.day, event.time) : isPolling(g, event) ? "Termin gesucht" : "Termin noch offen"}</p>
        {event.audience !== "alle" ? <span className="badge">{AUDIENCE_LABEL[event.audience]}</span> : null}
        <Infos event={event} />
        <div className="actions">
          <ShareButton text={shareText(g, event, url)} />
          {event.day ? (
            <a className="button" href={`/termin/${event.id}/kalender`}>
              In meinen Kalender
            </a>
          ) : null}
          <Link className="button" href={`/termin/${event.id}/bearbeiten`}>
            Ändern
          </Link>
        </div>
      </section>
      <Poll g={g} event={event} />
      <Coming g={g} event={event} />
      <Tasks g={g} event={event} />
      <Costs g={g} event={event} />
      {event.separate ? <Settlement g={g} scope={event.id} /> : null}
      <details className="fold">
        <summary>Verlauf</summary>
        <div className="card">
          <ActivityList g={g} items={activity} />
        </div>
      </details>
    </Shell>
  );
}

function Infos({ event }: { event: EventItem }) {
  const map = `https://maps.apple.com/?q=${encodeURIComponent([event.place, event.address].filter(Boolean).join(", "))}`;
  return (
    <dl className="infos">
      {event.place || event.address ? (
        <>
          <dt>Ort</dt>
          <dd>
            {event.place}
            {event.place && event.address ? <br /> : null}
            {event.address ? (
              <a href={map} target="_blank" rel="noreferrer">
                {event.address}
              </a>
            ) : null}
          </dd>
        </>
      ) : null}
      {event.meeting ? (
        <>
          <dt>Treffpunkt</dt>
          <dd>{event.meeting}</dd>
        </>
      ) : null}
      {event.link ? (
        <>
          <dt>Link</dt>
          <dd>
            <a href={event.link} target="_blank" rel="noreferrer">
              {new URL(event.link).hostname}
            </a>
          </dd>
        </>
      ) : null}
      {event.note ? (
        <>
          <dt>Notiz</dt>
          <dd className="note">{event.note}</dd>
        </>
      ) : null}
    </dl>
  );
}

function Poll({ g, event }: { g: Group; event: EventItem }) {
  if (!isPolling(g, event)) return null;
  const options = optionsOf(g, event.id);
  const best = Math.max(...options.map((o) => o.yes * 100 + o.maybe));
  const mayFix = event.createdBy === g.me.id || g.me.isAdmin;
  const mayVote = isInvited(g, event, g.me);
  const names = (ids: string[]) => g.persons.filter((p) => ids.includes(p.id)).map((p) => personLabel(g, p)).join(", ");
  return (
    <section className="card">
      <h2>Wann passt es?</h2>
      {options.map((o) => {
        const mine = o.votes.find((v) => v.personId === g.me.id)?.vote;
        const yes = names(o.votes.filter((v) => v.vote === "ja").map((v) => v.personId));
        return (
          <div key={o.id} className="option">
            <p>
              <strong>{formatShort(o.day, o.time)}</strong>
              {best > 0 && o.yes * 100 + o.maybe === best ? <span className="badge ok">vorn</span> : null}
            </p>
            {o.votes.length ? (
              <p className="hint">
                {o.yes} ja · {o.maybe} vielleicht · {o.no} nein{yes ? ` (Ja: ${yes})` : ""}
              </p>
            ) : null}
            {mayVote ? (
              <ActionForm action={voteAction} className="segmented">
                <input type="hidden" name="id" value={o.id} />
                {(["ja", "vielleicht", "nein"] as const).map((v) => (
                  <button key={v} name="vote" value={v} aria-pressed={mine === v}>
                    {v === "ja" ? "Ja" : v === "nein" ? "Nein" : "Vielleicht"}
                  </button>
                ))}
              </ActionForm>
            ) : null}
          </div>
        );
      })}
      {mayFix ? (
        <details>
          <summary>Termin festlegen</summary>
          <div className="choices">
            {[...options]
              .sort((x, y) => y.yes * 100 + y.maybe - (x.yes * 100 + x.maybe))
              .map((o) => (
                <ActionForm key={o.id} action={fixDateAction} confirm={`${formatShort(o.day, o.time)} festlegen? Ja- und Nein-Stimmen werden zu Zu- und Absagen.`}>
                  <input type="hidden" name="id" value={o.id} />
                  <button>{formatShort(o.day, o.time)}</button>
                </ActionForm>
              ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function Coming({ g, event }: { g: Group; event: EventItem }) {
  const a = attendance(g, event);
  const people = invited(g, event);
  const own = people.filter((p) => p.familyId === g.me.familyId);
  const status = (id: string) => (a.coming.some((p) => p.id === id) ? "ja" : a.declined.some((p) => p.id === id) ? "nein" : null);
  const list = (items: { name: string }[]) => items.map((x) => x.name).join(", ");
  return (
    <section className="card">
      <h2>Wer ist dabei?</h2>
      <p className="hint">{comingLabel(a)}</p>
      {own.length > 1 && a.coming.filter((p) => p.familyId === g.me.familyId).length < own.length ? (
        <ActionForm action={respondAction}>
          <input type="hidden" name="id" value={event.id} />
          {own.map((p) => (
            <input key={p.id} type="hidden" name="person" value={p.id} />
          ))}
          <button className="primary" name="status" value="ja">
            {event.audience === "alle" ? "Ganze Familie dabei" : "Wir sind alle dabei"}
          </button>
        </ActionForm>
      ) : null}
      {own.map((p) => (
        <div key={p.id} className="line">
          <span>{p.name}</span>
          <ActionForm action={respondAction} className="segmented">
            <input type="hidden" name="id" value={event.id} />
            <input type="hidden" name="person" value={p.id} />
            <button name="status" value="ja" aria-pressed={status(p.id) === "ja"} aria-label={`${p.name} ist dabei`}>
              Dabei
            </button>
            <button name="status" value="nein" aria-pressed={status(p.id) === "nein"} aria-label={`${p.name} kann nicht`}>
              Nein
            </button>
          </ActionForm>
        </div>
      ))}
      <ul className="lines families">
        {g.families
          .filter((f) => f.id !== g.me.familyId && people.some((p) => p.familyId === f.id))
          .map((f) => {
            const inFamily = (x: { familyId: string }) => x.familyId === f.id;
            const coming = [...a.coming.filter(inFamily), ...a.guests.filter(inFamily)];
            const declined = a.declined.filter(inFamily);
            const waiting = a.waiting.filter(inFamily);
            return (
              <li key={f.id}>
                <span>{f.name}</span>
                <span className="right">
                  {coming.length ? <span className="plus">✓ {list(coming)}</span> : null}
                  {declined.length ? <span className="minus">✗ {list(declined)}</span> : null}
                  {waiting.length ? <span className="hint">? {list(waiting)}</span> : null}
                </span>
              </li>
            );
          })}
      </ul>
      {a.guests
        .filter((x) => x.familyId === g.me.familyId)
        .map((x) => (
          <div key={x.id} className="line">
            <span>{x.name} (Gast)</span>
            <ActionForm action={removeGuestAction}>
              <input type="hidden" name="id" value={x.id} />
              <button className="quiet" aria-label={`Gast ${x.name} entfernen`}>
                Entfernen
              </button>
            </ActionForm>
          </div>
        ))}
      {g.me.isAdmin ? <AnswerForOthers g={g} event={event} waiting={a.waiting.filter((p) => p.familyId !== g.me.familyId)} /> : null}
      <details>
        <summary>Gast mitbringen</summary>
        <ActionForm action={addGuestAction} className="inline" resetOnOk>
          <input type="hidden" name="id" value={event.id} />
          <input name="name" maxLength={40} required placeholder="Vorname" aria-label="Vorname des Gastes" />
          <button>Eintragen</button>
        </ActionForm>
      </details>
    </section>
  );
}

/** Nur für die Verwaltung: Zusagen eintragen, die woanders kamen, etwa in WhatsApp. */
function AnswerForOthers({ g, event, waiting }: { g: Group; event: EventItem; waiting: Person[] }) {
  if (waiting.length === 0) return null;
  return (
    <details>
      <summary>Für andere antworten ({waiting.length})</summary>
      <ActionForm action={respondAction}>
        <input type="hidden" name="id" value={event.id} />
        {waiting.map((p) => (
          <input key={p.id} type="hidden" name="person" value={p.id} />
        ))}
        <button name="status" value="ja">
          Alle {waiting.length} sind dabei
        </button>
      </ActionForm>
      {waiting.map((p) => (
        <div key={p.id} className="line">
          <span>{personLabel(g, p)}</span>
          <ActionForm action={respondAction} className="segmented">
            <input type="hidden" name="id" value={event.id} />
            <input type="hidden" name="person" value={p.id} />
            <button name="status" value="ja" aria-label={`${personLabel(g, p)} ist dabei`}>
              Dabei
            </button>
            <button name="status" value="nein" aria-label={`${personLabel(g, p)} kann nicht`}>
              Nein
            </button>
          </ActionForm>
        </div>
      ))}
    </details>
  );
}

function Tasks({ g, event }: { g: Group; event: EventItem }) {
  const tasks = tasksOf(g, event.id);
  return (
    <section className="card">
      <h2>Aufgaben und Mitbringen</h2>
      {tasks.length === 0 ? <p className="hint">Noch nichts eingetragen.</p> : null}
      {tasks.map((t) => {
        const mine = t.by.find((x) => x.person.id === g.me.id)?.qty ?? 0;
        const free = t.qty - t.taken;
        return (
          <div key={t.id} className={free > 0 ? "line" : "line done"}>
            <span>
              {t.qty > 1 ? `${t.qty} × ` : ""}
              {t.title}
              <small>
                {t.by.length ? t.by.map((x) => (t.qty > 1 ? `${x.qty} × ${personLabel(g, x.person)}` : personLabel(g, x.person))).join(", ") : ""}
                {free > 0 ? `${t.by.length ? " · " : ""}${t.qty > 1 ? `${free} offen` : "offen"}` : ""}
              </small>
            </span>
            <Stepper action={claimTaskAction} id={t.id} value={mine} free={free} single={t.qty === 1 ? ["Ich", "✓ Ich"] : undefined} label={t.title} />
          </div>
        );
      })}
      <ActionForm action={addTaskAction} className="inline" resetOnOk>
        <input type="hidden" name="id" value={event.id} />
        <input name="qty" inputMode="numeric" className="tiny" placeholder="1" aria-label="Anzahl" />
        <input name="title" maxLength={80} required placeholder="Zum Beispiel Salat" aria-label="Was wird gebraucht?" />
        <button>Hinzufügen</button>
      </ActionForm>
      {tasks.length ? (
        <details>
          <summary>Eintrag löschen</summary>
          {tasks.map((t) => (
            <div key={t.id} className="line">
              <span>{t.title}</span>
              <ActionForm action={trashTaskAction}>
                <input type="hidden" name="id" value={t.id} />
                <button className="quiet danger" aria-label={`${t.title} löschen`}>
                  Löschen
                </button>
              </ActionForm>
            </div>
          ))}
        </details>
      ) : null}
    </section>
  );
}

function Costs({ g, event }: { g: Group; event: EventItem }) {
  const expenses = g.expenses.filter((e) => e.eventId === event.id && !e.deletedAt);
  return (
    <section className="card" id="kosten">
      <h2>Kosten</h2>
      {expenses.length === 0 ? <p className="hint">Noch keine Ausgaben.</p> : null}
      {expenses.map((e) => (
        <ExpenseItem key={e.id} g={g} event={event} expense={e} />
      ))}
      <Link className="button primary" href={`/termin/${event.id}/ausgabe`}>
        + Ausgabe
      </Link>
      {event.separate ? null : (
        <p className="hint">
          Zählt in den laufenden Saldo der <Link href="/kasse">Kasse</Link>.
        </p>
      )}
    </section>
  );
}

function ExpenseItem({ g, event, expense }: { g: Group; event: EventItem; expense: Expense }) {
  const shares = g.shares.filter((s) => s.expenseId === expense.id);
  const own = shares.filter((s) => s.familyId === g.me.familyId).reduce((n, s) => n + (s.qty ?? 0), 0);
  const free = openQuantity(expense, g.shares);
  const isPayer = expense.payerFamily === g.me.familyId;
  const mayTick = isPayer || expense.createdBy === g.me.id;
  const mayEdit = mayManage(g, expense);
  const receipt = expense.mode === "rechnung" ? receiptSummary(g, expense) : null;
  const debts = shares.filter((s) => s.familyId !== expense.payerFamily);
  const done = free === 0 && !receipt?.openPieces && debts.every((s) => shareState(s, g.transfers) === "bezahlt");
  const declined = new Set(attendance(g, event).declined.map((p) => p.id));
  const dropped = g.persons.filter((p) => expense.participants.includes(p.id) && declined.has(p.id));

  return (
    <article className="expense">
      <header>
        <span>
          <strong>{expense.title}</strong>
          <small>
            {familyPeople(g, event, expense.payerFamily)} hat bezahlt
            {expense.mode === "menge" ? ` · ${expense.qty} × ${formatEuro(expense.unit!)}` : { person: " · pro Person", familie: " · pro Familie", rechnung: " · nach Rechnung" }[expense.mode]}
          </small>
        </span>
        <strong>{formatEuro(expense.amount)}</strong>
      </header>
      {expense.mode === "menge" ? (
        <div className="line">
          <span>
            Wir nehmen
            <small>{free > 0 ? `${free} von ${expense.qty} noch frei` : "alle vergeben"}</small>
          </span>
          <Stepper action={setQuantityAction} id={expense.id} value={own} free={free} label={expense.title} />
        </div>
      ) : null}
      {receipt ? (
        <Link className={receipt.openPieces ? "button primary" : "button"} href={`/termin/${event.id}/ausgabe/${expense.id}/rechnung`}>
          {receipt.openPieces ? "Ankreuzen, was ihr hattet" : "Rechnung ansehen"}
        </Link>
      ) : null}
      <ul className="lines">
        {shares.map((s) => {
          const state = shareState(s, g.transfers);
          const payer = s.familyId === expense.payerFamily;
          return (
            <li key={s.id}>
              <span>
                {familyPeople(g, event, s.familyId)}
                {s.qty ? ` (${s.qty})` : ""}: {formatEuro(s.cents)}
              </span>
              {payer ? (
                <span className="hint">selbst</span>
              ) : mayTick && state !== "abrechnung" && !s.settlementId && s.familyId !== g.me.familyId ? (
                <ActionForm action={markShareAction}>
                  <input type="hidden" name="id" value={s.id} />
                  <button
                    name="paid"
                    value={s.paid ? "nein" : "ja"}
                    className={s.paid ? "tick on" : "tick"}
                    aria-pressed={s.paid}
                    aria-label={`${familyPeople(g, event, s.familyId)} hat bezahlt`}
                  >
                    {s.paid ? "✓ Bezahlt" : "Bezahlt?"}
                  </button>
                </ActionForm>
              ) : (
                <span className={state === "bezahlt" ? "badge ok" : "badge"}>
                  {state === "bezahlt" ? "✓ Bezahlt" : state === "abrechnung" ? "in Abrechnung" : "offen"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {free > 0 ? <p className="open">{free} × noch frei, trägt bis dahin {familyPeople(g, event, expense.payerFamily)}.</p> : null}
      {receipt?.openPieces ? (
        <p className="open">
          {formatEuro(receipt.openCents)} noch nicht angekreuzt, trägt bis dahin {familyPeople(g, event, expense.payerFamily)}.
        </p>
      ) : null}
      {dropped.length ? (
        <p className="open">Inzwischen abgesagt: {dropped.map((p) => personLabel(g, p)).join(", ")}. Der Anteil bleibt, bis jemand die Ausgabe ändert.</p>
      ) : null}
      {done ? <p className="badge ok">✓ Erledigt</p> : null}
      {mayEdit ? (
        <Link className="small-link" href={`/termin/${event.id}/ausgabe/${expense.id}`}>
          Ändern
        </Link>
      ) : null}
    </article>
  );
}
