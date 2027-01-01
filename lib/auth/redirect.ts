export const LOGIN_PATH = "/login";
export const HOME_PATH = "/";

/** Seiten der App, auf die nach dem Login zurückgeleitet werden darf (ohne Query-Parameter). */
export const APP_PATHS: readonly string[] = [HOME_PATH, "/kasse", "/verlauf", "/verwaltung", "/neu"];

/** Links aus WhatsApp führen auf ein Event; erlaubt ist nur genau diese Form. */
const EVENT_PATH = /^\/termin\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Ziel nach dem Login. Erlaubt sind nur die festen Seiten der App;
 * alles andere (fremde Hosts, //, Backslashes, Pfad-Tricks, Query-Parameter) führt auf die Startseite.
 * Schützt vor Open Redirects über den Parameter `next`.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return HOME_PATH;
  return APP_PATHS.includes(raw) || EVENT_PATH.test(raw) ? raw : HOME_PATH;
}

/** Login-Adresse mit Rücksprungziel (nur wenn es ein erlaubtes Ziel außer der Startseite ist). */
export function loginPath(next: unknown): string {
  const target = safeNextPath(next);
  return target === HOME_PATH ? LOGIN_PATH : `${LOGIN_PATH}?next=${encodeURIComponent(target)}`;
}

/**
 * Ergänzt eine Weiterleitung der Neon-Auth-Middleware auf die Login-Seite um das Rücksprungziel.
 * Die Middleware übernimmt nur Query-Parameter, nicht den ursprünglichen Pfad.
 * Andere Weiterleitungen bleiben unverändert (Rückgabe null).
 */
export function loginRedirectWithReturn(location: string, requestUrl: string): string | null {
  const request = new URL(requestUrl);
  let target: URL;
  try {
    target = new URL(location, request);
  } catch {
    return null;
  }
  if (target.origin !== request.origin || target.pathname !== LOGIN_PATH) return null;
  return new URL(loginPath(request.pathname), request).toString();
}
