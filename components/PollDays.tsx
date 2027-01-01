"use client";

import { useState } from "react";
import { addDays, formatShort, isDay, proposeDays, type DayKind } from "../lib/dates";
import { MAX_OPTIONS } from "../lib/forms";
import type { DateOption } from "../lib/model";

type Pick = DayKind | "eigene";
const PICKS: [Pick, string][] = [
  ["abends", "Abends unter der Woche"],
  ["wochenende", "Wochenende"],
  ["eigene", "Eigene Tage"],
];

/** Vorschläge für die Abstimmung: passende Tage kommen von selbst, unpassende tippt man weg. */
export function PollDays({ options, today }: { options: DateOption[]; today: string }) {
  const [pick, setPick] = useState<Pick>(options.length ? "eigene" : "wochenende");
  const [from, setFrom] = useState(addDays(today, 1));
  const [off, setOff] = useState<Set<string>>(new Set());
  const [time, setTime] = useState("");
  const [rows, setRows] = useState(Math.max(2, options.length));
  const days = pick === "eigene" ? [] : proposeDays(pick, isDay(from) && from >= today ? from : addDays(today, 1), MAX_OPTIONS);
  const chosen = days.filter((d) => !off.has(d));

  return (
    <div className="stack">
      <fieldset className="choices">
        <legend>Welche Tage kommen infrage?</legend>
        {PICKS.map(([value, label]) => (
          <label key={value} className="chip">
            <input
              type="radio"
              name="pollDays"
              value={value}
              checked={pick === value}
              onChange={() => {
                setPick(value);
                setTime(value === "abends" ? "19:00" : "");
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>

      {pick === "eigene" ? (
        <>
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
          {rows < MAX_OPTIONS ? (
            <button type="button" className="quiet" onClick={() => setRows(rows + 1)}>
              + Vorschlag
            </button>
          ) : null}
        </>
      ) : (
        <>
          <fieldset className="choices">
            <legend>Was nicht passt, wegtippen</legend>
            {days.map((d) => (
              <label key={d} className="chip">
                <input
                  type="checkbox"
                  checked={!off.has(d)}
                  onChange={() =>
                    setOff((old) => {
                      const next = new Set(old);
                      if (!next.delete(d)) next.add(d);
                      return next;
                    })
                  }
                />
                {formatShort(d)}
              </label>
            ))}
          </fieldset>
          {chosen.map((d) => (
            <div key={d} hidden>
              <input type="hidden" name="optionDay" value={d} />
              <input type="hidden" name="optionTime" value={time} />
            </div>
          ))}
          <div className="row">
            <label>
              Frühestens ab
              <input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              Uhrzeit
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
        </>
      )}
    </div>
  );
}
