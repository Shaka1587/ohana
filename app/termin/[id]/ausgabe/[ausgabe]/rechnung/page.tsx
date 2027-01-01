import Link from "next/link";
import { notFound } from "next/navigation";
import { claimItemAction, splitItemAction } from "../../../../../actions";
import { ActionForm } from "../../../../../../components/ActionForm";
import { Shell } from "../../../../../../components/Shell";
import { Stepper } from "../../../../../../components/Stepper";
import { formatEuro } from "../../../../../../lib/money";
import { amountLabel, receiptItems, receiptSummary, type ItemView } from "../../../../../../lib/receipt";
import { eaters, familyPeople, mayManage } from "../../../../../../lib/view";
import { getEvent } from "../../../event";

const SPLITS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

type Props = { params: Promise<{ id: string; ausgabe: string }>; searchParams: Promise<{ fuer?: string | string[] }> };

/** Ankreuzen, was man hatte. Jeder Tipp wird sofort gespeichert, damit alle am Tisch denselben Stand sehen. */
export default async function ReceiptPage({ params, searchParams }: Props) {
  const { g, event } = await getEvent(params);
  const { ausgabe } = await params;
  const { fuer } = await searchParams;
  const expense = g.expenses.find((e) => e.id === ausgabe && e.eventId === event.id && e.mode === "rechnung" && !e.deletedAt);
  if (!expense) notFound();

  const manage = mayManage(g, expense);
  const people = eaters(g, event, expense);
  const family = (manage && people.find((x) => x.family.id === fuer)?.family.id) || g.me.familyId;
  const own = family === g.me.familyId;
  const label = (id: string) => people.find((x) => x.family.id === id)?.label ?? familyPeople(g, event, id);
  const items = receiptItems(g, expense.id);
  const s = receiptSummary(g, expense);
  const due = g.shares.filter((x) => x.expenseId === expense.id && x.familyId === family).reduce((n, x) => n + x.cents, 0);
  const here = `/termin/${event.id}/ausgabe/${expense.id}`;

  return (
    <Shell g={g} tab="termine" title={expense.title} back={`/termin/${event.id}#kosten`}>
      {manage && people.length > 1 ? (
        <nav className="card" aria-label="Für wen ankreuzen">
          <h2>Für wen?</h2>
          <div className="choices">
            {people.map((x) => (
              <Link key={x.family.id} className="chip" href={`${here}/rechnung?fuer=${x.family.id}`} replace scroll={false} aria-current={x.family.id === family}>
                {x.label}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}
      <section className="card">
        <h2>{own ? "Was hattet ihr?" : `Was hatte ${label(family)}?`}</h2>
        {items.map((i) => {
          const mine = i.by.find((x) => x.family.id === family)?.qty ?? 0;
          return (
            <div key={i.id} className={i.free > 0 || mine > 0 ? "line" : "line done"}>
              <span>
                {i.qty > 1 ? `${i.qty} × ` : ""}
                {i.title}
                <small>
                  {formatEuro(i.cents)}
                  {i.by.length ? ` · ${i.by.map((x) => (i.units > 1 ? `${amountLabel(x.qty, i)} ${label(x.family.id)}` : label(x.family.id))).join(", ")}` : ""}
                  {i.free > 0 ? ` · ${i.units > 1 ? `${amountLabel(i.free, i)} offen` : "offen"}` : ""}
                </small>
                <SplitItem item={i} />
              </span>
              <Stepper
                action={claimItemAction}
                id={i.id}
                value={mine}
                free={i.free}
                label={i.title}
                shown={amountLabel(mine, i)}
                single={i.units === 1 ? (own ? ["Hatten wir", "✓ Wir"] : ["Ankreuzen", "✓ Dabei"]) : undefined}
              >
                <input type="hidden" name="family" value={family} />
                <input type="hidden" name="units" value={i.units} />
              </Stepper>
            </div>
          );
        })}
      </section>
      <section className="card saldo sticky">
        <span>
          {own ? "Von euch angekreuzt" : `Angekreuzt für ${label(family)}`}
          <small>{s.openPieces > 0 ? `Noch offen: ${formatEuro(s.openCents)}, trägt bis dahin ${label(expense.payerFamily)}` : "Alles angekreuzt ✓"}</small>
        </span>
        <strong>{formatEuro(due)}</strong>
      </section>
      {s.extra !== 0 ? (
        <p className="hint">
          Im Betrag steckt {s.extra > 0 ? "das Trinkgeld" : "der Rabatt"} schon drin: {formatEuro(s.extra)} auf alle Posten verteilt.
        </p>
      ) : null}
      {manage ? (
        <Link className="small-link" href={here}>
          Rechnung ändern
        </Link>
      ) : null}
    </Shell>
  );
}

/** Flaschen und Platten durch die Zahl der Leute teilen, immer die ganze Zeile. Meist unnötig, deshalb eingeklappt. */
function SplitItem({ item }: { item: ItemView }) {
  const split = item.units !== item.qty;
  return (
    <details className="split">
      <summary>{split ? `durch ${item.units} geteilt, je ${formatEuro(Math.round(item.cents / item.units))}` : "teilen"}</summary>
      <p className="hint">{item.qty > 1 ? `Wie viele Leute teilen sich alle ${item.qty}?` : "Wie viele Leute teilen sich das?"}</p>
      <ActionForm action={splitItemAction} className="split-by">
        <input type="hidden" name="id" value={item.id} />
        <button name="units" value={item.qty} aria-pressed={!split} aria-label={`${item.title} nicht teilen`}>
          gar nicht
        </button>
        {SPLITS.map((n) => (
          <button key={n} name="units" value={n} aria-pressed={split && item.units === n} aria-label={`${item.title} durch ${n} teilen`}>
            {n}
          </button>
        ))}
      </ActionForm>
    </details>
  );
}
