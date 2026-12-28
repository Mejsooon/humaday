import { bearerToken, isAppToken } from "@/lib/auth/bearer";

// An app connected through MCP could put its token into the session cookie. Supabase accepts it as the user, so refuse
// it here, before getUser() can vouch for it to code that uses the secret key. The answer is that of an ended session.
export const cookieFetch: typeof fetch = async (input, init) => {
  const token = bearerToken(new Headers(init?.headers).get("authorization"));
  if (token && isAppToken(token))
    return Response.json({ code: 403, error_code: "session_not_found", msg: "app token" }, { status: 403, headers: { "x-supabase-api-version": "2024-01-01" } });
  return fetch(input, init);
};
