import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { Db, Row } from "../lib/db";
import type { Group } from "../lib/model";
import { loadGroup } from "../lib/store";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** Echte Postgres-Datenbank im Speicher mit Migration und Seed; Abfragen laufen als app_user, also mit RLS und Rechten. */
export async function createTestDb(): Promise<{ db: Db; owner: PGlite }> {
  const owner = new PGlite();
  await owner.exec("CREATE ROLE app_user LOGIN NOBYPASSRLS");
  await owner.exec(read("db/migrations/001_schema.sql"));
  await owner.exec(read("db/migrations/002_rechnung.sql"));
  await owner.exec(read("db/migrations/003_familie.sql"));
  await owner.exec(read("db/seed/ci.sql"));
  const db: Db = {
    transaction: (stmts) =>
      owner.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE app_user");
        const results: Row[][] = [];
        for (const s of stmts) results.push((await tx.query<Row>(s.text, s.params ?? [])).rows);
        return results;
      }),
  };
  return { db, owner };
}

export const F = {
  welle: "fa000000-0000-4000-8000-000000000001",
  palme: "fa000000-0000-4000-8000-000000000002",
  koralle: "fa000000-0000-4000-8000-000000000003",
  duene: "fa000000-0000-4000-8000-000000000004",
};
const person = (n: number) => `ae000000-0000-4000-8000-0000000000${n}`;
export const P = {
  wim: person(11), wanda: person(12), willi: person(13), wilma: person(14),
  pit: person(21), pia: person(22), pelle: person(23),
  kai: person(31), kira: person(32), dirk: person(41), dora: person(42),
};

export async function group(db: Db, userId: string): Promise<Group> {
  const g = await loadGroup(db, userId);
  if (!g) throw new Error("kein Zugang");
  return g;
}

export function form(values: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of [v].flat()) f.append(k, x);
  return f;
}
