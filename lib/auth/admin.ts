/**
 * Konten anlegen über das Admin-Plugin von Neon Auth. Läuft mit der Sitzung der Verwaltung:
 * Neon prüft dort zusätzlich selbst die Rolle „admin“.
 */
import { randomBytes } from "node:crypto";

type AnyFn = (body: Record<string, unknown>) => Promise<unknown>;
type Answer = { data: Record<string, unknown> | null; code: string | null };

function method(auth: unknown, name: string): AnyFn {
  const admin = (auth as Record<string, unknown>)?.admin as Record<string, unknown> | undefined;
  const fn = admin?.[name];
  if (typeof fn !== "function") throw new Error(`Neon-Auth-SDK: Methode admin.${name} fehlt`);
  return (body) => (fn as AnyFn).call(admin, body);
}

function toAnswer(raw: unknown): Answer {
  const { data, error } = (raw ?? {}) as { data?: unknown; error?: { code?: unknown } | null };
  if (error) return { data: null, code: typeof error.code === "string" ? error.code : "UNERWARTET" };
  return { data: (data ?? null) as Record<string, unknown> | null, code: null };
}

export type CreateAccount = (email: string, name: string) => Promise<{ userId: string } | { code: string }>;

/**
 * Legt ein Konto an und liefert die User-ID. Gibt es die Adresse schon, wird das vorhandene Konto genommen
 * (z. B. wenn beim ersten Versuch die Verbindung abriss).
 * Neon verlangt ein Passwort: Es ist zufällig, wird nirgends gespeichert und nie benutzt; der Login läuft per Mail-Code.
 */
export function accountCreator(auth: unknown): CreateAccount {
  return async (email, name) => {
    const created = toAnswer(await method(auth, "createUser")({ email, name, password: randomBytes(48).toString("base64url"), role: "user" }));
    const id = (created.data?.user as { id?: unknown } | undefined)?.id;
    if (typeof id === "string" && id !== "") return { userId: id };

    const found = toAnswer(
      await method(auth, "listUsers")({ query: { searchValue: email, searchField: "email", searchOperator: "contains", limit: 20 } }),
    );
    const users = Array.isArray(found.data?.users) ? (found.data.users as { id?: unknown; email?: unknown }[]) : [];
    const match = users.find((u) => typeof u.email === "string" && u.email.toLowerCase() === email);
    if (typeof match?.id === "string" && match.id !== "") return { userId: match.id };
    return { code: created.code ?? "UNERWARTET" };
  };
}
