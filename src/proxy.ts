import { NextResponse, type NextRequest } from "next/server";

import { CONNECT_COOKIE, CONNECT_PATH, CONNECT_SECONDS, connectPath, isRequestId } from "@/features/mcp/connect-path";
import { checkPhone, refuse } from "@/features/phone/check-phone";
import { PHONE_ACCOUNT_PATH, PHONE_PATH, VERSION_HEADER } from "@/features/phone/contract";
import { isMcpOn } from "@/features/mcp/switch";
import { isTooOld } from "@/features/phone/version";
import { readAccountState } from "@/lib/auth/account-state";
import { bearerToken } from "@/lib/auth/bearer";
import { resolveRoute } from "@/lib/auth/route-guard";
import { updateSession } from "@/lib/supabase/proxy-session";

// Existing routes that a token opens. Anything else would reach a page, also the one for a missing address, and pages
// run Server Actions without a check of the function's name.
const PHONE_ROUTES = /^\/api\/(eksport|powiadomienia|sejf|rozmowy(\/[^/]+)?)$/;

// Apps connected through MCP. The routes check the token themselves and answer 401 instead of a redirect. Exact
// addresses, for the reason above.
const MCP_ROUTES = ["/api/mcp", "/.well-known/oauth-protected-resource"];

// Requests of the phone app, signed with a token: JSON instead of redirects
async function phoneProxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (isTooOld(request.headers.get(VERSION_HEADER))) return refuse("version");
  // It checks the account itself, by the name of the function
  if (pathname === PHONE_PATH) return NextResponse.next();
  if (!PHONE_ROUTES.test(pathname)) return refuse("missing");

  const account = await checkPhone(request.headers);
  if (typeof account === "string") return refuse(account);
  const { stage, deletionRequestedAt } = account;
  const isClosed = resolveRoute({ pathname, isLoggedIn: true, isOnboarded: stage !== "onboarding", deletionRequestedAt, needsStart: stage === "start" });
  return isClosed ? refuse(stage === "active" ? "missing" : stage) : NextResponse.next();
}

export async function proxy(request: NextRequest) {
  // Without the Supabase configuration (for example a local build) there is nothing to refresh, so let it through
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    return NextResponse.next();
  }

  if (MCP_ROUTES.includes(request.nextUrl.pathname)) return NextResponse.next();
  if (bearerToken(request.headers.get("authorization"))) return phoneProxy(request);
  // A cookie is not enough here, so no other site can call it from the user's browser
  if (request.nextUrl.pathname === PHONE_PATH) return refuse("session");
  // Signing in on the phone. The cookies of a browser have no meaning there, so they are not refreshed.
  if (request.nextUrl.pathname === PHONE_ACCOUNT_PATH) return isTooOld(request.headers.get(VERSION_HEADER)) ? refuse("version") : NextResponse.next();

  const { response, user, supabase } = await updateSession(request);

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
    // With a token also the addresses skipped above, except the cron routes, which have their own secret
    { source: "/((?!api/cron/(?:powiadomienia|zdjecia)$).*)", has: [{ type: "header", key: "authorization" }] },
  ],
};
