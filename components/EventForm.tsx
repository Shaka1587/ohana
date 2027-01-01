"use client";

import { useState } from "react";
import { saveEventAction } from "../app/actions";
import type { Audience, DateOption, EventItem, Family, Person } from "../lib/model";
import { ActionForm } from "./ActionForm";

type Props = { event?: EventItem; options?: DateOption[]; chosen?: string[]; families: Family[]; persons: Person[]; today: string };
type When = "fest" | "abstimmung" | "offen";

export function EventForm({ event, options = [], chosen = [], families, persons, today }: Props) {
  const [when, setWhen] = useState<When>(event ? (event.day ? "fest" : options.length ? "abstimmung" : "offen") : "fest");
  const [audience, setAudience] = useState<Audience>(event?.audience ?? "alle");
  const [rows, setRows] = useState(Math.max(2, options.length));

  return (
    <ActionForm action={saveEventAction} className="stack">
      {event ? <input type="hidden" name="id" value={event.id} /> : null}
      <label>
        Was steht an?
        <input name="title" defaultValue={event?.title} maxLength={80} required placeholder="Zum Beispiel Karnevalssitzung" />
      </label>

      <fieldset className="choices">
        <legend>Wann?</legend>
        {(
          [
            ["fest", "Termin steht"],
            ["abstimmung", "Abstimmen"],
            ["offen", "Noch offen"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="chip">
            <input type="radio" name="when" value={value} checked={when === value} onChange={() => setWhen(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {when === "fest" ? (
        <div className="row">
          <label>
            Datum
            <input type="date" name="day" defaultValue={event?.day ?? ""} min={event ? undefined : today} required />
          </label>
          <label>
            Uhrzeit
            <input type="time" name="time" defaultValue={event?.time ?? ""} />
          </label>
        </div>
      ) : null}
      {when === "abstimmung" ? (
        <div className="stack">
          {Array.from({ length: rows }, (_, i) => (
            <div className="row" key={i}>
              <label>
                Vorschlag {i + 1}
                <input type="date" name="optionDay" defaultValue={options[i]?.day ?? ""} />
              </label>
              <label>
                Uhrzeit
                <input type="time" name="optionTime" defaultValue={options[i]?.time ?? ""} />
              </label>
            </div>
          ))}
          {rows < 5 ? (
            <button type="button" className="quiet" onClick={() => setRows(rows + 1)}>
              + Vorschlag
            </button>
          ) : null}
        </div>
      ) : null}

      <fieldset className="choices">
        <legend>Für wen?</legend>
        {(
          [
            ["alle", "Alle"],
            ["maenner", "Männer"],
            ["frauen", "Frauen"],
            ["erwachsene", "Erwachsene"],
            ["auswahl", "Eigene Auswahl"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="chip">
            <input type="radio" name="audience" value={value} checked={audience === value} onChange={() => setAudience(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {audience === "auswahl" ? (
        <div className="people">
          {families.map((f) => (
            <fieldset key={f.id} className="choices">
              <legend>{f.name}</legend>
              {persons
                .filter((p) => p.familyId === f.id && !p.removed)
                .map((p) => (
                  <label key={p.id} className="chip">
                    <input type="checkbox" name="people" value={p.id} defaultChecked={chosen.includes(p.id)} />
                    {p.name}
                  </label>
                ))}
            </fieldset>
          ))}
        </div>
      ) : null}

      <label>
        Ort
        <input name="place" defaultValue={event?.place} maxLength={120} placeholder="Zum Beispiel Stadthalle" />
      </label>
      <details open={Boolean(event && (event.address || event.meeting || event.link || event.note || event.separate))}>
        <summary>Mehr Angaben</summary>
        <div className="stack">
          <label>
            Adresse
            <input name="address" defaultValue={event?.address} maxLength={200} autoComplete="off" />
          </label>
          <label>
            Treffpunkt
            <input name="meeting" defaultValue={event?.meeting} maxLength={200} placeholder="Zum Beispiel 18 Uhr am Bahnhof" />
          </label>
          <label>
            Link (Buchung, Karten)
            <input name="link" defaultValue={event?.link} maxLength={500} inputMode="url" autoCapitalize="none" autoCorrect="off" />
          </label>
          <label>
            Notiz
            <textarea name="note" defaultValue={event?.note} maxLength={2000} rows={3} />
          </label>
          <label className="check">
            <input type="checkbox" name="separate" defaultChecked={event?.separate} />
            <span>
              Getrennt abrechnen
              <small>Zum Beispiel für einen Urlaub. Zählt nicht in den laufenden Saldo.</small>
            </span>
          </label>
        </div>
      </details>
      <button className="primary">{event ? "Speichern" : "Event anlegen"}</button>
    </ActionForm>
  );
}
