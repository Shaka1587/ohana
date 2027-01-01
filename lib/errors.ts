/** Feste Schlüssel aus der Datenbank (db/migrations, „OHANA:…“) in verständliche Sätze. */
export const ERROR_TEXT: Record<string, string> = {
  KEIN_ZUGANG: "Du hast gerade keinen Zugang.",
  KEIN_RECHT: "Das darf nur, wer es eingetragen hat, oder die Familie, die es betrifft.",
  NICHT_SELBST: "Den eigenen Anteil kannst du nicht selbst abhaken. Das macht, wer das Geld bekommt.",
  NICHT_GENUG: "So viele sind nicht mehr frei. Vielleicht war gerade jemand schneller.",
  SCHON_BEZAHLT: "Hier ist schon etwas bezahlt oder in einer Abrechnung. Nimm zuerst den Haken zurück.",
  IN_ABRECHNUNG: "Dieser Anteil steckt in der laufenden Abrechnung und wird dort abgehakt.",
  LAEUFT_SCHON: "Es läuft schon eine Abrechnung. Erst müssen alle Eingänge abgehakt sein.",
  SCHON_ABGERECHNET: "Dieses Event steckt schon in einer Abrechnung. „Getrennt abrechnen“ lässt sich jetzt nicht mehr umschalten.",
  NICHTS_OFFEN: "Es ist nichts offen.",
  VERALTET: "Inzwischen hat sich etwas geändert. Schau kurz drüber und versuch es noch einmal.",
  NOCH_OFFEN: "An diesem Event ist noch Geld offen. Gleicht das erst aus.",
  SUMME: "Die Aufteilung geht nicht auf. Bitte prüf die Eingaben.",
  TEILUNG: "Davon ist schon ein Teil angekreuzt, der dann nicht mehr aufgeht. Nehmt die Kreuze kurz raus und teilt neu.",
  WEG: "Das gibt es nicht mehr. Vielleicht wurde es gerade gelöscht.",
};
export const GENERIC_ERROR = "Das hat nicht geklappt. Bitte versuch es noch einmal.";

/** Fehler mit einem Satz für die Oberfläche (Eingaben). */
export class InputError extends Error {}

/** Satz für die Oberfläche oder null, wenn der Fehler unbekannt ist (dann loggen). */
export function errorText(error: unknown): string | null {
  if (error instanceof InputError) return error.message;
  const e = error as { message?: unknown; code?: unknown };
  const key = typeof e?.message === "string" ? /OHANA:([A-Z_]+)/.exec(e.message)?.[1] : undefined;
  if (key && key in ERROR_TEXT) return ERROR_TEXT[key];
  if (e?.code === "42501") return ERROR_TEXT.KEIN_RECHT; // RLS oder fehlendes Recht
  return null;
}

/** Logzeile ohne Eingaben: nur der Datenbankcode, nie die Meldung (sie kann Werte enthalten). */
export function errorLine(where: string, error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  return `[${where}] fehlgeschlagen: code=${typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : "-"}`;
}
