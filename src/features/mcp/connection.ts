import "server-only";

import type { AuthInfo } from "@modelcontextprotocol/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { readableWith } from "@/features/assistant/access";
import { changeableModules, type ChangeModule, type SourceKey } from "@/features/assistant/sources";
import { bearerToken } from "@/lib/auth/bearer";
import { markReadOnly, readOnlyFetch } from "@/lib/supabase/read-only";
import { createTokenClient } from "@/lib/supabase/token-client";
import type { Database } from "@/types/database";
import { authServer } from "./config";
import { healthForApp, MCP_CONSENT_VERSION } from "./consent";
import { isMcpFor } from "./switch";

export type Connection = {
  id: string;
  // Can only read. Everything is planned with it.
  supabase: SupabaseClient<Database>;
  // Only for carrying a change out
  changer: SupabaseClient<Database>;
  userId: string;
  sources: SourceKey[];
  // Only among the modules it may read
  changeModules: ChangeModule[];
  weightKg: number | null;
  auth: AuthInfo;
};

// Who asks through a connected app. null = the app has to connect again. An outage throws: the app would otherwise
// drop a good connection.
export async function readConnection(request: Request): Promise<Connection | null> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return null;

  const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth;
  // It throws for something that only looks like a token, and returns every other error, an outage too
  const { data, error } = await auth.getClaims(token).catch(() => ({ data: null, error: null }));
  // 0 or none = the keys of Supabase could not be read
  if (error && !(error.status && error.status >= 400 && error.status < 500 && error.status !== 429)) throw error;
  const claims = data?.claims;
  // The session of a person has no client_id, and it must not be given to an app
  if (!claims || claims.iss !== authServer() || typeof claims.client_id !== "string") return null;
  const { sub: userId, client_id: clientId } = claims;
  if (!isMcpFor(userId)) return null;

  // The database lets this token in only with the secret, an open connection and a live session (check_request)
  const headers = { "x-mcp-secret": process.env.MCP_SECRET! };
  const supabase = markReadOnly(createTokenClient(token, null, { headers, fetch: readOnlyFetch }));
  const [connection, profile] = await Promise.all([
    supabase.from("mcp_connections").select("id, read_modules, change_modules, created_at").eq("user_id", userId).eq("client_id", clientId).is("ended_at", null).gte("consent_version", MCP_CONSENT_VERSION).maybeSingle(),
    supabase.from("profiles").select("modules, health_consent, health_consent_at, weight_kg").eq("user_id", userId).maybeSingle(),
  ]);
  const refused = connection.error ?? profile.error;
  if (refused?.message === "app_refused") return null;
  if (refused) throw new Error(`MCP connection: ${refused.code}`);
  if (!connection.data || !profile.data) return null;

  const { id, read_modules: readModules, change_modules: allowed, created_at } = connection.data;
  const health_consent = healthForApp(profile.data, created_at);
  const { readable, sources } = readableWith(readModules, { modules: profile.data.modules, health_consent });
  return {
    id,
    supabase,
    changer: createTokenClient(token, null, { headers }),
    userId,
    sources,
    changeModules: changeableModules(readable).filter((key) => allowed.includes(key)),
    weightKg: health_consent === false ? null : profile.data.weight_kg,
    auth: { token, clientId, scopes: [], expiresAt: claims.exp },
  };
}
