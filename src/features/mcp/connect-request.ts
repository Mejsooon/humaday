import "server-only";

import { isAboutPersonFor } from "@/features/assistant/memory/about-person-switch";
import { createClient } from "@/lib/supabase/server";
import { appAt, isRequestId, type App } from "./connect-path";
import { connectModules, MCP_CONSENT_VERSION, type ConnectModule } from "./consent";
import { isMcpFor } from "./switch";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ConnectRequest =
  | { kind: "ask"; app: App; clientId: string; email: string; modules: ConnectModule[]; asksAbout: boolean; isFree: boolean }
  | { kind: "connected"; app: App; address: string }
  | { kind: "unknown"; host: string }
  | { kind: "expired" };

const isOutage = ({ status }: { status?: number }) => !(status && status >= 400 && status < 500 && status !== 429);

// Supabase answers 4xx for a request that is old, used or of another person. An outage throws.
export async function readConnectRequest(supabase: Supabase, id: unknown): Promise<ConnectRequest> {
  if (!isRequestId(id)) return { kind: "expired" };
  const { data: person, error: personError } = await supabase.auth.getUser();
  if (personError && isOutage(personError)) throw new Error(`Connect request, person: ${personError.status}`);
  if (!person.user || !isMcpFor(person.user.id)) return { kind: "expired" };
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error) {
    if (isOutage(error)) throw new Error(`Connect request: ${error.status}`);
    return { kind: "expired" };
  }
  // Supabase remembers an earlier approval and lets the app in without asking
  if (!("authorization_id" in data)) {
    const app = appAt(data.redirect_url);
    return !app || (await hasStaleGrant(supabase)) ? { kind: "expired" } : { kind: "connected", app, address: data.redirect_url };
  }

  const app = appAt(data.redirect_uri);
  if (!app) return { kind: "unknown", host: URL.canParse(data.redirect_uri) ? new URL(data.redirect_uri).host : "" };

  const { data: profile, error: profileError } = await supabase.from("profiles").select("modules, health_consent, plan").eq("user_id", data.user.id).maybeSingle();
  if (profileError || !profile) throw new Error(`Connect request, profile: ${profileError?.code}`);
  return { kind: "ask", app, clientId: data.client.id, email: data.user.email, modules: connectModules(profile), asksAbout: isAboutPersonFor(data.user.id), isFree: profile.plan === "free" };
}

// An approval in Supabase with no open connection here, or with one given to an older text: the app would get in and be refused at every call. Taking the
// approval back makes the next attempt ask again.
async function hasStaleGrant(supabase: Supabase): Promise<boolean> {
  const [grants, open] = await Promise.all([supabase.auth.oauth.listGrants(), supabase.from("mcp_connections").select("client_id").is("ended_at", null).gte("consent_version", MCP_CONSENT_VERSION)]);
  if (grants.error || open.error) throw new Error("Connect request: grants");
  const stale = grants.data.filter(({ client }) => !open.data.some(({ client_id }) => client_id === client.id));
  for (const { client } of stale) {
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId: client.id });
    if (error) throw new Error("Connect request: revoke");
  }
  return stale.length > 0;
}
