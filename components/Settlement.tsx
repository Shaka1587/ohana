import { cancelSettlementAction, markTransferAction, startSettlementAction } from "../app/actions";
import type { Group, Transfer } from "../lib/model";
import { formatShort } from "../lib/dates";
import { formatEuro, formatSigned } from "../lib/money";
import { balances, lastSettlement, openDebts, planPayments, runningSettlement } from "../lib/split";
import { familyName } from "../lib/view";
import { ActionForm } from "./ActionForm";

/** Saldo je Familie und Abrechnung, für den laufenden Saldo (scope = null) oder ein getrenntes Event. */
export function Settlement({ g, scope }: { g: Group; scope: string | null }) {
  const saldo = balances(g, scope);
  const rows = g.families.filter((f) => scope === null || saldo.get(f.id) !== 0);
  const debts = openDebts(g, scope);
  const running = runningSettlement(g, scope);
  const last = lastSettlement(g, scope);
  const plan = planPayments(debts, g.families);
  const canCancel = running && running.transfers.every((t) => !t.received) && (running.settlement.createdBy === g.me.id || g.me.isAdmin);

  return (
    <>
      <section className="card">
        <h2>{scope === null ? "Saldo" : "Saldo dieses Events"}</h2>
        {rows.length === 0 ? <p className="hint">Alles ausgeglichen.</p> : null}
        <ul className="lines">
          {rows.map((f) => {
            const cents = saldo.get(f.id)!;
            return (
              <li key={f.id} className={f.id === g.me.familyId ? "mine" : undefined}>
                <span>{f.name}</span>
                <strong className={cents > 0 ? "plus" : cents < 0 ? "minus" : undefined}>{formatSigned(cents)}</strong>
              </li>
            );
          })}
        </ul>
        <p className="hint">Plus bekommt Geld, Minus zahlt.</p>
      </section>

      {running ? (
        <section className="card">
          <h2>Laufende Abrechnung</h2>
          <p className="hint">Wer Geld bekommt, hakt den Eingang ab.</p>
          <Transfers g={g} transfers={running.transfers} />
          {canCancel ? (
            <ActionForm action={cancelSettlementAction} confirm="Abrechnung abbrechen? Die Anteile sind dann wieder einzeln offen.">
              <input type="hidden" name="id" value={running.settlement.id} />
              <button className="quiet">Abrechnung abbrechen</button>
            </ActionForm>
          ) : null}
        </section>
      ) : debts.length > 0 ? (
        <section className="card">
          <h2>Alles ausgleichen</h2>
          {plan.length === 0 ? (
            <p>Eure offenen Anteile heben sich genau auf. Es muss niemand etwas zahlen.</p>
          ) : (
            <ul className="lines">
              {plan.map((p) => (
                <li key={`${p.from}${p.to}`}>
                  <span>
                    {familyName(g, p.from)} → {familyName(g, p.to)}
                  </span>
                  <strong>{formatEuro(p.cents)}</strong>
                </li>
              ))}
            </ul>
          )}
          <ActionForm
            action={startSettlementAction}
            confirm="Abrechnung starten? Alle offenen Anteile werden gebündelt und nicht mehr einzeln abgehakt."
          >
            {scope ? <input type="hidden" name="scope" value={scope} /> : null}
            <button className="primary">Abrechnung starten</button>
          </ActionForm>
        </section>
      ) : null}

      {!running && last ? (
        <details className="fold">
          <summary>Letzte Abrechnung vom {formatShort(last.settlement.day)}</summary>
          <div className="card">
            <p className="hint">Ein falscher Haken lässt sich hier zurücknehmen.</p>
            <Transfers g={g} transfers={last.transfers} />
          </div>
        </details>
      ) : null}
    </>
  );
}

function Transfers({ g, transfers }: { g: Group; transfers: Transfer[] }) {
  return (
    <ul className="lines">
      {transfers.map((t) => (
        <li key={t.id}>
          <span>
            {familyName(g, t.from)} → {familyName(g, t.to)}
            <br />
            <strong>{formatEuro(t.cents)}</strong>
          </span>
          {t.to === g.me.familyId ? (
            <ActionForm action={markTransferAction}>
              <input type="hidden" name="id" value={t.id} />
              <button name="received" value={t.received ? "nein" : "ja"} className={t.received ? "tick on" : "tick"} aria-pressed={t.received}>
                {t.received ? "✓ Eingegangen" : "Eingegangen?"}
              </button>
            </ActionForm>
          ) : (
            <span className={t.received ? "badge ok" : "badge"}>{t.received ? "✓ Eingegangen" : "offen"}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
