import { NextResponse, type NextRequest } from "next/server";
import { readSessionValue, SESSION_COOKIE } from "@/lib/auth/session";
import { sessionIsLive } from "@/lib/auth/live";

/*
 * Everything needs a signed-in agent, except what customers and other tools must reach:
 * the login page, the return form (/r/… and its API) and the knowledge base API
 * (which checks its own token). Server actions are POSTs to these same paths, so they are covered too.
 */
const PUBLIC = [/^\/login(\/|$)/, /^\/r\//, /^\/api\/returns\//, /^\/api\/kb$/];

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();
  let ok = false;
  try {
    const s = readSessionValue(request.cookies.get(SESSION_COOKIE)?.value);
    // A disabled agent, or one signed out everywhere, is stopped here too (actions included).
    ok = !!s && (await sessionIsLive(s.agentId, s.version));
  } catch (e) {
    console.error("[auth]", e instanceof Error ? e.message : e);
    ok = false; // APP_SECRET missing or the database is down: nobody gets in
  }
  if (ok) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|notify-icon.svg|maplibre/).*)"],
};
