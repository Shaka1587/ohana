import { grantAccessAction, saveFamilyAction, savePersonAction, setAccessAction, setRemovedAction } from "../actions";
import { ActionForm } from "../../components/ActionForm";
import { Shell } from "../../components/Shell";
import type { Family, Group, Kind, Person } from "../../lib/model";
import { getContext } from "../../lib/page";
import { firstNames, KIND_LABEL } from "../../lib/view";

/** Alle pflegen hier die Namen ihrer eigenen Familie. Die Verwaltung sieht alle Familien und dazu die Zugänge. */
export default async function Families() {
  const { g } = await getContext();
  const admin = g.me.isAdmin;
  const boss = g.persons.find((p) => p.isAdmin)?.name;
  return (
    <Shell g={g} tab="verwaltung" title={admin ? "Familien" : "Deine Familie"}>
      {g.families
        .filter((f) => admin || f.id === g.me.familyId)
        .map((f) => (
          <FamilyCard key={f.id} g={g} f={f} />
        ))}
      {admin ? (
        <section className="card">
          <h2>Neue Familie</h2>
          <ActionForm action={saveFamilyAction} className="inline" resetOnOk>
            <input name="name" maxLength={40} required placeholder="Name oder Spitzname" aria-label="Name der Familie" />
            <button>Anlegen</button>
          </ActionForm>
        </section>
      ) : (
        <p className="hint">Was ihr hier eintragt, sehen alle in der Gruppe. Zugänge zur App vergibt {boss ?? "die Verwaltung"}.</p>
      )}
    </Shell>
  );
}

function FamilyCard({ g, f }: { g: Group; f: Family }) {
  const admin = g.me.isAdmin;
  const members = g.persons.filter((p) => p.familyId === f.id);
  return (
    <section className="card">
      <h2>{f.name}</h2>
      <ActionForm action={saveFamilyAction} className="inline">
        <input type="hidden" name="id" value={f.id} />
        <input key={f.surname} name="name" defaultValue={f.surname} maxLength={40} placeholder="Nachname (freiwillig)" aria-label="Nachname" autoComplete="off" />
        <button>Speichern</button>
      </ActionForm>
      <p className="hint">Ohne Nachnamen steht in der App „{firstNames(g.persons, f.id)}“.</p>
      {members
        .filter((p) => admin || !p.removed)
        .map((p) => (
          <PersonItem key={p.id} p={p} admin={admin} />
        ))}
      <details>
        <summary>Person hinzufügen</summary>
        <p className="hint">Kinder gehen auch ohne Namen, dann steht da „Kind 1“.</p>
        <ActionForm action={savePersonAction} className="inline" resetOnOk>
          <input type="hidden" name="familyId" value={f.id} />
          <MemberFields kind={admin ? "mann" : "kind"} />
          <button>Hinzufügen</button>
        </ActionForm>
      </details>
      {!admin && members.some((p) => p.removed) ? (
        <details>
          <summary>Entfernt</summary>
          {members
            .filter((p) => p.removed)
            .map((p) => (
              <div key={p.id} className="line">
                <span>{p.name}</span>
                {p.hasLogin ? null : <RemoveButton p={p} />}
              </div>
            ))}
        </details>
      ) : null}
    </section>
  );
}

function PersonItem({ p, admin }: { p: Person; admin: boolean }) {
  const state = !admin ? "" : p.removed ? "entfernt" : p.kind === "kind" ? "" : !p.hasLogin ? "kein Zugang" : p.active ? "✓ Zugang" : "gesperrt";
  return (
    <details className="person">
      <summary>
        {p.name} <small>{KIND_LABEL[p.kind]}</small> {state ? <span className={state.startsWith("✓") ? "badge ok" : "badge"}>{state}</span> : null}
      </summary>
      <div className="stack">
        {p.removed ? null : (
          <ActionForm action={savePersonAction} className="inline">
            <input type="hidden" name="id" value={p.id} />
            <MemberFields key={p.name + p.kind} name={p.name} kind={p.kind} fixed={p.hasLogin} />
            <button>Speichern</button>
          </ActionForm>
        )}
        {admin && p.kind !== "kind" && !p.hasLogin && !p.removed ? (
          <ActionForm action={grantAccessAction} className="inline">
            <input type="hidden" name="id" value={p.id} />
            <input name="email" type="email" required placeholder="Mailadresse" aria-label={`Mailadresse von ${p.name}`} autoComplete="off" />
            <button>Freischalten</button>
          </ActionForm>
        ) : null}
        {p.isAdmin || (p.hasLogin && !admin) ? null : (
          <div className="actions">
            {admin && p.hasLogin && !p.removed ? (
              <ActionForm action={setAccessAction}>
                <input type="hidden" name="id" value={p.id} />
                <button name="active" value={p.active ? "nein" : "ja"}>
                  {p.active ? "Zugang sperren" : "Zugang wieder öffnen"}
                </button>
              </ActionForm>
            ) : null}
            <RemoveButton p={p} />
          </div>
        )}
      </div>
    </details>
  );
}

function MemberFields({ name, kind, fixed }: { name?: string; kind: Kind; /** Wer einen Zugang hat, bleibt erwachsen. */ fixed?: boolean }) {
  return (
    <>
      <input name="name" defaultValue={name} maxLength={40} placeholder="Vorname" aria-label="Vorname" autoComplete="off" />
      <select name="kind" defaultValue={kind} aria-label="Mann, Frau oder Kind">
        {(Object.keys(KIND_LABEL) as Kind[])
          .filter((k) => k !== "kind" || !fixed)
          .map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
      </select>
    </>
  );
}

function RemoveButton({ p }: { p: Person }) {
  return (
    <ActionForm action={setRemovedAction} confirm={p.removed ? undefined : `${p.name} aus den Listen nehmen? Bisherige Einträge bleiben.`}>
      <input type="hidden" name="id" value={p.id} />
      <button name="removed" value={p.removed ? "nein" : "ja"} className="quiet" aria-label={p.removed ? `${p.name} wieder aufnehmen` : `${p.name} entfernen`}>
        {p.removed ? "Wieder aufnehmen" : "Entfernen"}
      </button>
    </ActionForm>
  );
}
