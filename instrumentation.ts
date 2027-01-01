/** Start der App: prüft vor der ersten Anfrage die tatsächliche Datenbankrolle. Umgeht sie RLS, startet der Server nicht. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getAppDb } = await import("./lib/db");
  await getAppDb();
}
