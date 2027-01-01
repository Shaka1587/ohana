import { redirect } from "next/navigation";
import { getSessionUserId } from "../../lib/auth/server";
import { safeNextPath } from "../../lib/auth/redirect";
import { appName } from "../../lib/brand";
import { LoginForm } from "./LoginForm";

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default async function LoginPage({ searchParams }: Props) {
  const { next: raw } = await searchParams;
  const next = safeNextPath(Array.isArray(raw) ? raw[0] : raw);
  if ((await getSessionUserId()) !== null) redirect(next);
  return (
    <main className="alone">
      <p className="brand big">{appName()}</p>
      <h1>Schön, dass du da bist</h1>
      <p>Gib deine Mailadresse ein. Du bekommst einen Code, ein Passwort brauchst du nicht.</p>
      <LoginForm next={next} />
      <p className="hint">Keine Mail da? Schau auch im Spam-Ordner nach.</p>
    </main>
  );
}
