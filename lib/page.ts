import { cache } from "react";
import { redirect } from "next/navigation";
import { getAppDb, type Db } from "./db";
import { getSessionUserId } from "./auth/server";
import { LOGIN_PATH } from "./auth/redirect";
import { loadGroup } from "./store";
import type { Group } from "./model";

export type Context = { db: Db; userId: string; g: Group };

/** Einziger Weg der Seiten an Daten: geprüfte Sitzung, dann das Bild der Gruppe. Ohne Freischaltung → /kein-zugang. */
export const getContext = cache(async (): Promise<Context> => {
  const userId = await getSessionUserId();
  if (userId === null) redirect(LOGIN_PATH);
  const db = await getAppDb();
  const g = await loadGroup(db, userId);
  if (g === null) redirect("/kein-zugang");
  return { db, userId, g };
});
