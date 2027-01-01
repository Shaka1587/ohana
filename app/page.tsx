import Link from "next/link";
import { after } from "next/server";
import { EventCard } from "../components/EventCard";
import { Shell } from "../components/Shell";
import { asUser } from "../lib/db";
import { errorLine } from "../lib/errors";
import { formatSigned } from "../lib/money";
import { getContext } from "../lib/page";
import { balances } from "../lib/split";
import { todayBerlin } from "../lib/dates";
import { agenda } from "../lib/view";

export default async function Home() {
  const { db, userId, g } = await getContext();
  const { mine, others, past } = agenda(g, todayBerlin());
  const saldo = balances(g, null).get(g.me.familyId) ?? 0;

  // Fristen (30 Tage Papierkorb, 12 Monate Events) nebenbei einhalten, ohne die Seite zu bremsen.
  after(async () => {
    try {
      await asUser(db, userId, [{ text: "select cleanup()" }]);
    } catch (error) {
      console.error(errorLine("aufraeumen", error));
    }
  });

  return (
    <Shell g={g} tab="termine" title="Was steht an?">
      <Link href="/kasse" className="card saldo">
        <span>Euer Saldo</span>
        <strong className={saldo > 0 ? "plus" : saldo < 0 ? "minus" : undefined}>{formatSigned(saldo)}</strong>
      </Link>
      <Link href="/neu" className="button primary">
        + Neues Event
      </Link>
      {mine.length === 0 ? <p className="card">Gerade ist nichts geplant. Leg los!</p> : null}
      {mine.map((e) => (
        <EventCard key={e.id} g={g} event={e} />
      ))}
      {others.length ? (
        <details className="fold">
          <summary>Weitere Termine ({others.length})</summary>
          {others.map((e) => (
            <EventCard key={e.id} g={g} event={e} />
          ))}
        </details>
      ) : null}
      {past.length ? (
        <details className="fold">
          <summary>Archiv ({past.length})</summary>
          {past.map((e) => (
            <EventCard key={e.id} g={g} event={e} past />
          ))}
        </details>
      ) : null}
    </Shell>
  );
}
