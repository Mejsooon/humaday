import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

export class SupabaseUnavailableError extends Error {
  name = "SupabaseUnavailableError";
}

// Works as the owner of the token, so RLS applies as with cookies.
export function createTokenClient(token: string, userAgent: string | null, more?: { headers?: Record<string, string>; fetch?: typeof fetch }) {
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: more?.fetch, headers: { Authorization: `Bearer ${token}`, ...(userAgent && { "User-Agent": userAgent }), ...more?.headers } },
  });
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = async (jwt) => {
    // Without an argument it would look for a session and find none
    const answer = await getUser(jwt ?? token);
    // The callers take "no user" for a lost session. Only a clear answer that the token is bad may count,
    // not an outage or a rate limit.
    const status = answer.error?.status ?? 0;
    if (answer.error && !(status >= 400 && status < 500 && status !== 429)) throw new SupabaseUnavailableError();
    return answer;
  };
  return client;
}
