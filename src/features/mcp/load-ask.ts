import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";
import { APPS } from "./connect-path";
import { mcpOriginFor } from "./config";
import { MCP_CONSENT_VERSION } from "./consent";

// What "Zapytaj" needs to know. null = MCP is off here or for this account, so there is no "Zapytaj". Throws on a read error.
export async function loadAskInClaude(supabase: SupabaseClient<Database>, userId: string): Promise<{ connected: boolean } | null> {
  if (!(await mcpOriginFor(userId))) return null;
  // The same condition as for the list in Settings
  const { data, error } = await supabase.from("mcp_connections").select("id").eq("user_id", userId).eq("client_name", APPS.Claude.name).is("ended_at", null).gte("consent_version", MCP_CONSENT_VERSION).limit(1);
  if (error) throw new Error(`Ask in Claude: ${error.code}`);
  return { connected: data.length > 0 };
}
