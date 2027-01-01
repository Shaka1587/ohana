/**
 * Prüfung von Umgebungsvariablen beim ersten Zugriff.
 * Grundsatz: Fehlermeldungen nennen nur den Variablennamen und das erwartete Protokoll –
 * nie den Wert, Teile davon (auch nicht das gefundene Protokoll) oder den Hostnamen.
 */

/** Liefert den Wert zurück, wenn er ein gültiger URL mit Protokoll https: ist; sonst Fehler ohne Wert. */
export function checkAuthBaseUrl(value: string | undefined, name = "NEON_AUTH_BASE_URL"): string {
  if (!value) throw new Error(`Umgebungsvariable ${name} fehlt`);
  let protocol: string;
  try {
    protocol = new URL(value).protocol;
  } catch {
    protocol = "";
  }
  if (protocol !== "https:") throw new Error(`Umgebungsvariable ${name} muss ein gültiger URL sein und mit https:// beginnen`);
  return value;
}
