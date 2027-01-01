import { NextResponse, type NextRequest } from "next/server";
import { getAuth } from "./lib/auth/server";
import { LOGIN_PATH, loginRedirectWithReturn } from "./lib/auth/redirect";

type Middleware = (request: NextRequest) => Promise<NextResponse>;

let middleware: Middleware | null = null;

/**
 * Routenschutz über die Neon-Auth-Middleware. Öffentlich sind nur /login, /api/auth (SDK) und die Symbole unten.
 * Weiterleitungen auf /login bekommen das Ziel mit, damit ein Link aus WhatsApp nach dem Login beim Event landet.
 * Das ist nur die erste Hürde: Jede Seite und jede Aktion prüft die Sitzung selbst, die Datenbank die Mitgliedschaft.
 */
export default async function proxy(request: NextRequest): Promise<NextResponse> {
  middleware ??= getAuth().middleware({ loginUrl: LOGIN_PATH });
  const response = await middleware(request);

  const location = response.headers.get("location");
  if (location === null) return response;
  const withReturn = loginRedirectWithReturn(location, request.url);
  if (withReturn === null) return response;

  const redirect = NextResponse.redirect(withReturn, response.status);
  for (const cookie of response.headers.getSetCookie()) redirect.headers.append("Set-Cookie", cookie);
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico$|icon.png$|apple-icon.png$|manifest.webmanifest$).*)"],
};
