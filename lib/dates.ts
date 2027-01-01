/** Datum und Uhrzeit sind Ortszeit in Berlin und werden als Text geführt. */
const ZONE = "Europe/Berlin";

export function todayBerlin(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE }).format(now);
}

export function isDay(raw: unknown): raw is string {
  if (typeof raw !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(raw)) return false;
  const d = new Date(`${raw}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(raw);
}

export function isTime(raw: unknown): raw is string {
  return typeof raw === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw);
}

const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const SHORT = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const STAMP = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: ZONE });

/** Sa., 16.1. · 19:11 Uhr */
export function formatShort(day: string, time: string | null = null): string {
  return SHORT.format(noon(day)) + (time ? ` · ${time} Uhr` : "");
}
export function formatLong(day: string, time: string | null = null): string {
  return LONG.format(noon(day)) + (time ? ` · ${time} Uhr` : "");
}
export function formatStamp(iso: string): string {
  return STAMP.format(new Date(iso));
}

/** Berliner Ortszeit → UTC-Zeitpunkt (Sommer- und Winterzeit über Intl). */
export function berlinToUtc(day: string, time: string): Date {
  const guess = new Date(`${day}T${time}:00Z`);
  const offset = (d: Date) => {
    const local = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, dateStyle: "short", timeStyle: "medium" }).format(d);
    return new Date(`${local.replace(" ", "T")}Z`).getTime() - d.getTime();
  };
  const first = new Date(guess.getTime() - offset(guess));
  return new Date(guess.getTime() - offset(first));
}

export function addDays(day: string, n: number): string {
  const d = noon(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
