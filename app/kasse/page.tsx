import Link from "next/link";
import { Settlement } from "../../components/Settlement";
import { Shell } from "../../components/Shell";
import { formatEuro } from "../../lib/money";
import { getContext } from "../../lib/page";
import { balances, openDebts } from "../../lib/split";
import { familyName } from "../../lib/view";

export default async function Cashbox() {
  const { g } = await getContext();
  const debts = openDebts(g, null).filter((d) => d.from === g.me.familyId || d.to === g.me.familyId);
  const separate = g.events.filter((e) => e.separate && !e.deletedAt && [...balances(g, e.id).values()].some((c) => c !== 0));
  return (
    <Shell g={g} tab="kasse" title="Wer schuldet wem?">
      <Settlement g={g} scope={null} />
      {debts.length ? (
        <section className="card">
          <h2>Offen bei euch</h2>
          <ul className="lines">
            {debts.map((d) => (
              <li key={d.shareId}>
                <Link href={`/termin/${d.eventId}#kosten`}>
                  {g.expenses.find((e) => e.id === d.expenseId)?.title}
                  <small>{d.from === g.me.familyId ? `an ${familyName(g, d.to)}` : `von ${familyName(g, d.from)}`}</small>
                </Link>
                <strong className={d.from === g.me.familyId ? "minus" : "plus"}>{formatEuro(d.cents)}</strong>
              </li>
            ))}
          </ul>
          <p className="hint">Einzeln abhaken geht direkt an der Ausgabe.</p>
        </section>
      ) : null}
      {separate.length ? (
        <section className="card">
          <h2>Getrennt abgerechnet</h2>
          <ul className="lines">
            {separate.map((e) => (
              <li key={e.id}>
                <Link href={`/termin/${e.id}#kosten`}>{e.title}</Link>
                <span className="badge">offen</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Shell>
  );
}
