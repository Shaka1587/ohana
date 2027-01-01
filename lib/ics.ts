import type { EventItem } from "./model";
import { addDays, berlinToUtc } from "./dates";

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** RFC 5545: Zeilen höchstens 75 Bytes, Fortsetzung mit führendem Leerzeichen. */
function fold(line: string): string {
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    if (Buffer.byteLength(current + char) > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = "";
    }
    current += char;
  }
  return [...parts, current].join("\r\n ");
}

/** Kalenderdatei für einen festen Termin. Ohne Uhrzeit ganztägig, sonst drei Stunden. */
export function eventToIcs(event: EventItem, url: string, now: Date = new Date()): string | null {
  if (!event.day) return null;
  const compact = (day: string) => day.replaceAll("-", "");
  const when = event.time
    ? (() => {
        const start = berlinToUtc(event.day!, event.time!);
        return [`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + 3 * 3_600_000))}`];
      })()
    : [`DTSTART;VALUE=DATE:${compact(event.day)}`, `DTEND;VALUE=DATE:${compact(addDays(event.day, 1))}`];
  const place = [event.place, event.address].filter(Boolean).join(", ");
  const text = [event.meeting && `Treffpunkt: ${event.meeting}`, event.note, url].filter(Boolean).join("\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ohana//DE",
    "BEGIN:VEVENT",
    `UID:${event.id}@ohana`,
    `DTSTAMP:${stamp(now)}`,
    ...when,
    `SUMMARY:${escape(event.title)}`,
    ...(place ? [`LOCATION:${escape(place)}`] : []),
    `DESCRIPTION:${escape(text)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
