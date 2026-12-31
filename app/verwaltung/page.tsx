import { notFound } from "next/navigation";
import { grantAccessAction, saveFamilyAction, savePersonAction, setAccessAction, setRemovedAction } from "../actions";
import { ActionForm } from "../../components/ActionForm";
import { Shell } from "../../components/Shell";
import type { Person } from "../../lib/model";
import { getContext } from "../../lib/page";
import { KIND_LABEL } from "../../lib/view";

export default async function Admin() {
  const { g } = await getContext();
  if (!g.me.isAdmin) notFound();
  return (
    <Shell g={g} tab="verwaltung" title="Familien">
      {g.families.map((f) => (
        <section key={f.id} className="card">
          <h2>{f.name}</h2>
          {g.persons
            .filter((p) => p.familyId === f.id)
            .map((p) => (
              <PersonItem key={p.id} p={p} />
            ))}
          <details>
            <summary>Person hinzufügen</summary>
            <ActionForm action={savePersonAction} className="inline" resetOnOk>
              <input type="hidden" name="familyId" value={f.id} />
              <input name="name" maxLength={40} required placeholder="Vorname" aria-label="Vorname" />
              <KindSelect />
              <button>Hinzufügen</button>
            </ActionForm>
          </details>
          <details>
            <summary>Familie umbenennen</summary>
            <ActionForm action={saveFamilyAction} className="inline">
              <input type="hidden" name="id" value={f.id} />
              <input name="name" defaultValue={f.name} maxLength={40} required aria-label="Name der Familie" />
              <button>Speichern</button>
            </ActionForm>
          </details>
        </section>
      ))}
      <section className="card">
        <h2>Neue Familie</h2>
        <ActionForm action={saveFamilyAction} className="inline" resetOnOk>
          <input name="name" maxLength={40} required placeholder="Name oder Spitzname" aria-label="Name der Familie" />
          <button>Anlegen</button>
        </ActionForm>
      </section>
    </Shell>
  );
}

function KindSelect({ value }: { value?: Person["kind"] }) {
  return (
    <select name="kind" defaultValue={value ?? "mann"} aria-label="Mann, Frau oder Kind">
      {Object.entries(KIND_LABEL).map(([k, label]) => (
        <option key={k} value={k}>
          {label}
        </option>
      ))}
    </select>
  );
}

function PersonItem({ p }: { p: Person }) {
  const state = p.removed ? "entfernt" : p.kind === "kind" ? "" : !p.hasLogin ? "kein Zugang" : p.active ? "✓ Zugang" : "gesperrt";
  return (
    <details className="person">
      <summary>
        {p.name} <small>{KIND_LABEL[p.kind]}</small> {state ? <span className={state.startsWith("✓") ? "badge ok" : "badge"}>{state}</span> : null}
      </summary>
      <div className="stack">
        <ActionForm action={savePersonAction} className="inline">
          <input type="hidden" name="id" value={p.id} />
          <input name="name" defaultValue={p.name} maxLength={40} required aria-label="Vorname" />
          <KindSelect value={p.kind} />
          <button>Speichern</button>
        </ActionForm>
        {p.kind !== "kind" && !p.hasLogin && !p.removed ? (
          <ActionForm action={grantAccessAction} className="inline">
            <input type="hidden" name="id" value={p.id} />
            <input name="email" type="email" required placeholder="Mailadresse" aria-label={`Mailadresse von ${p.name}`} autoComplete="off" />
            <button>Freischalten</button>
          </ActionForm>
        ) : null}
        {p.isAdmin ? null : (
          <div className="actions">
            {p.hasLogin && !p.removed ? (
              <ActionForm action={setAccessAction}>
                <input type="hidden" name="id" value={p.id} />
                <button name="active" value={p.active ? "nein" : "ja"}>
                  {p.active ? "Zugang sperren" : "Zugang wieder öffnen"}
                </button>
              </ActionForm>
            ) : null}
            <ActionForm action={setRemovedAction} confirm={p.removed ? undefined : `${p.name} aus den Listen nehmen? Bisherige Einträge bleiben.`}>
              <input type="hidden" name="id" value={p.id} />
              <button name="removed" value={p.removed ? "nein" : "ja"} className="quiet">
                {p.removed ? "Wieder aufnehmen" : "Entfernen"}
              </button>
            </ActionForm>
          </div>
        )}
      </div>
    </details>
  );
}
