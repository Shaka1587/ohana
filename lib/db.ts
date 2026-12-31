import { neon } from "@neondatabase/serverless";

/** Rolle mit BYPASSRLS. Mit ihr darf sich die App nie verbinden. */
export const OWNER_ROLE = "neondb_owner";
export const APP_ROLE = "app_user";

export type Row = Record<string, unknown>;
export type Stmt = { text: string; params?: unknown[] };

/** Eine Datenbank, die mehrere Anweisungen in genau einer Transaktion ausführt. Umsetzungen: Neon (hier), PGlite (Tests). */
export interface Db {
  transaction(stmts: Stmt[], opts?: { readOnly?: boolean }): Promise<Row[][]>;
}

/**
 * Baut die Verbindungsadresse aus DATABASE_URL (Rolle app_user, ohne Passwort) und DATABASE_PASSWORD.
 * So trägt David nur das Passwort ein. Werte erscheinen nie in Fehlermeldungen.
 */
export function buildDatabaseUrl(url: string | undefined, password: string | undefined): string {
  if (!url) throw new Error("Umgebungsvariable DATABASE_URL fehlt");
  if (!password) throw new Error("Umgebungsvariable DATABASE_PASSWORD fehlt");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Umgebungsvariable DATABASE_URL ist kein gültiger Verbindungs-URL");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Umgebungsvariable DATABASE_URL muss mit postgresql:// beginnen");
  }
  if (parsed.username !== APP_ROLE) throw new Error(`DATABASE_URL muss als ${APP_ROLE} verbinden`);
  parsed.password = encodeURIComponent(password.trim());
  return parsed.toString();
}

export function neonDb(url: string): Db {
  const sql = neon(url);
  return {
    async transaction(stmts, opts = {}) {
      const results = await sql.transaction(
        stmts.map((s) => sql.query(s.text, s.params ?? [])),
        opts.readOnly ? { readOnly: true, isolationLevel: "RepeatableRead" } : {},
      );
      return results as Row[][];
    },
  };
}

/** Prüft, mit welcher Rolle die Verbindung wirklich läuft. Mit BYPASSRLS oder Superuser startet die App nicht. */
export async function verifyAppRole(db: Db): Promise<void> {
  const [[row]] = await db.transaction([
    { text: "select current_user::text as role, rolbypassrls, rolsuper from pg_roles where rolname = current_user" },
  ]);
  if (!row || row.role !== APP_ROLE || row.rolbypassrls !== false || row.rolsuper !== false) {
    throw new Error(`Die Datenbankrolle umgeht Row-Level Security; erlaubt ist nur ${APP_ROLE}.`);
  }
}

let appDb: Promise<Db> | null = null;

export function getAppDb(): Promise<Db> {
  appDb ??= (async () => {
    const db = neonDb(buildDatabaseUrl(process.env.DATABASE_URL, process.env.DATABASE_PASSWORD));
    await verifyAppRole(db);
    return db;
  })().catch((error: unknown) => {
    // Kurze Störung beim ersten Zugriff darf nicht dauerhaft hängen bleiben; geprüft wird jedes Mal neu.
    appDb = null;
    throw error;
  });
  return appDb;
}

/**
 * Führt Anweisungen für eine eingeloggte Person aus: eine Transaktion, zuerst set_config (gilt nur darin).
 * Die User-ID muss aus der geprüften Session stammen (lib/auth/server.ts). Was sichtbar und erlaubt ist, entscheidet die Datenbank.
 */
export async function asUser(db: Db, userId: string, stmts: Stmt[], opts: { readOnly?: boolean } = {}): Promise<Row[][]> {
  if (userId === "") throw new Error("User-ID fehlt");
  const results = await db.transaction([{ text: "select set_config('app.user_id', $1, true)", params: [userId] }, ...stmts], opts);
  return results.slice(1);
}
