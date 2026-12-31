import { NextResponse, type NextRequest } from "next/server";

import { CONNECT_COOKIE, CONNECT_PATH, CONNECT_SECONDS, connectPath, isRequestId } from "@/features/mcp/connect-path";
import { isMcpOn } from "@/features/mcp/switch";
import { readAccountState } from "@/lib/auth/account-state";
import { resolveRoute } from "@/lib/auth/route-guard";
import { updateSession } from "@/lib/supabase/proxy-session";

// Apps connected through MCP. The routes check the token themselves and answer 401 instead of a redirect. Exact
// addresses, because anything else would reach a page.
const MCP_ROUTES = ["/api/mcp", "/.well-known/oauth-protected-resource"];

export async function proxy(request: NextRequest) {
  // Without the Supabase configuration (for example a local build) there is nothing to refresh, so let it through
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    return NextResponse.next();
  }

  if (MCP_ROUTES.includes(request.nextUrl.pathname)) return NextResponse.next();

  const { response, user, supabase } = await updateSession(request);

  // The desktop app: the session is refreshed as for a page, and the routes check it themselves and answer with JSON
  if (request.nextUrl.pathname.startsWith("/api/program/")) return response;

  // The onboarding status and the deletion request come from one query, only for a signed-in user. A query error =
  // unknown state (null): then onboarding does not redirect.
  const { isOnboarded, deletionRequestedAt, needsStart } = user
    ? await readAccountState(supabase, user.id)
    : { isOnboarded: false, deletionRequestedAt: null, needsStart: false };

  const decision = resolveRoute({
    pathname: request.nextUrl.pathname,
    isLoggedIn: user != null,
    isOnboarded,
    deletionRequestedAt,
    needsStart,
  });

  // Connecting an app when the person is not signed in yet: the request waits in a cookie and comes back with the first
  // visit to the app
  const { pathname, searchParams } = request.nextUrl;
  const waiting = request.cookies.get(CONNECT_COOKIE)?.value;
  const comesBack = !decision && isMcpOn() && pathname === "/dzis" && request.method === "GET" && isRequestId(waiting);

  if (!decision && !comesBack) {
    // On the screen already, so the next visit to the app must not come back here
    if (waiting && pathname === CONNECT_PATH) response.cookies.delete(CONNECT_COOKIE);
    return response;
  }

  // The redirect must carry the session cookies set by updateSession and its no-cache headers
  const redirect = NextResponse.redirect(
    new URL(decision ? decision.redirect : connectPath(waiting!), request.url),
  );
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  for (const header of ["Cache-Control", "Expires", "Pragma"]) {
    const value = response.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  const requested = searchParams.get("authorization_id");
  if (comesBack) redirect.cookies.delete(CONNECT_COOKIE);
  else if (isMcpOn() && pathname === CONNECT_PATH && isRequestId(requested))
    redirect.cookies.set(CONNECT_COOKIE, requested, { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", maxAge: CONNECT_SECONDS, path: "/" });
  return redirect;
}

export const config = {
  matcher: [
    // Skips static files, image optimization, favicon, icons, the manifest, the service worker and cron routes
    // (/api/cron/* called without a session by pg_net; the route itself checks the secret)
    "/((?!_next/static|_next/image|favicon.ico|icons/|landscape/|manifest.webmanifest|sw.js|api/cron/).*)",
  ],
};
