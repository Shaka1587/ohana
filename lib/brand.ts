/**
 * Name der Gruppe. Kommt aus der Umgebung und nicht aus dem Repo, weil er echte Bezüge enthält (CLAUDE.md, „Daten und Sicherheit“).
 * Die Kurzform steht unter dem Symbol auf dem Home-Bildschirm; dort ist nur Platz für etwa 12 Zeichen.
 */
const read = (value: string | undefined, fallback: string) => value?.trim() || fallback;

export const appName = () => read(process.env.APP_NAME, "Ohana");
export const appShortName = () => read(process.env.APP_SHORT_NAME, appName());
