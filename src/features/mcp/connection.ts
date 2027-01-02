import "server-only";

import type { AuthInfo } from "@modelcontextprotocol/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { readableWith } from "@/features/assistant/access";
import { toneOf, type Tone } from "@/features/assistant/memory/tones";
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
  // Whether it may hear what the person said about themselves
  aboutPerson: boolean;
  tone: Tone;
  auth: AuthInfo;
};
// The conversation in the desktop app has no token of its own
export type Reach = Omit<Connection, "auth">;

// What a consent opens now. weightKg goes with the consent to health data.
export function reachOf(
  { read_modules, change_modules, created_at, about_person }: { read_modules: string[]; change_modules: string[]; created_at: string; about_person: boolean },
  profile: { modules: string[]; health_consent: boolean | null; health_consent_at: string | null; weight_kg: number | null },
): Pick<Connection, "sources" | "changeModules" | "weightKg" | "aboutPerson"> {
  const health_consent = healthForApp(profile, created_at);
  const { readable, sources } = readableWith(read_modules, { modules: profile.modules, health_consent });
  return { sources, changeModules: changeableModules(readable).filter((key) => change_modules.includes(key)), weightKg: health_consent === false ? null : profile.weight_kg, aboutPerson: about_person };
}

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
  const [connection, profile, settings] = await Promise.all([
    supabase.from("mcp_connections").select("id, read_modules, change_modules, created_at, about_person").eq("user_id", userId).eq("client_id", clientId).is("ended_at", null).gte("consent_version", MCP_CONSENT_VERSION).maybeSingle(),
    supabase.from("profiles").select("modules, health_consent, health_consent_at, weight_kg").eq("user_id", userId).maybeSingle(),
    supabase.from("assistant_settings").select("tone").eq("user_id", userId).maybeSingle(),
  ]);
  const refused = connection.error ?? profile.error ?? settings.error;
  if (refused?.message === "app_refused") return null;
  if (refused) throw new Error(`MCP connection: ${refused.code}`);
  if (!connection.data || !profile.data) return null;

  return {
    id: connection.data.id,
    supabase,
    changer: createTokenClient(token, null, { headers }),
    userId,
    ...reachOf(connection.data, profile.data),
    tone: toneOf(settings.data),
    auth: { token, clientId, scopes: [], expiresAt: claims.exp },
  };
}
