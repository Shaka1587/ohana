import { redirect } from "next/navigation";
import { signOutAction } from "../actions";
import { getSessionUserId } from "../../lib/auth/server";
import { LOGIN_PATH } from "../../lib/auth/redirect";

export default async function NoAccess() {
  if ((await getSessionUserId()) === null) redirect(LOGIN_PATH);
  return (
    <main className="alone">
      <h1>Kein Zugang</h1>
      <p>Du bist angemeldet, aber gerade nicht freigeschaltet. Melde dich bei dem, der dich eingeladen hat.</p>
      <form action={signOutAction}>
        <button className="primary">Abmelden</button>
      </form>
    </main>
  );
}
