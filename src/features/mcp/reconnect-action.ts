"use server";

import { idSchema } from "@/features/calendar/schemas";
import { createClient } from "@/lib/supabase/server";
import { MCP_CONSENT_VERSION } from "./consent";

// Supabase remembers the approval given to the older text and would let the app in without asking, so the first attempt to
// connect would fail (hasStaleGrant). Only for a connection that no longer works: an old screen must not end one renewed in
// another window. Nothing to tell the person when it fails, because the second attempt then works.
export async function forgetOldApproval(id: string): Promise<void> {
  if (!idSchema.safeParse(id).success) return;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data, error } = await supabase.from("mcp_connections").select("client_id").eq("id", id).eq("user_id", user.id).is("ended_at", null).lt("consent_version", MCP_CONSENT_VERSION).maybeSingle();
    if (error) throw new Error(error.code);
    if (!data) return;
    const revoked = await supabase.auth.oauth.revokeGrant({ clientId: data.client_id });
    if (revoked.error) throw new Error(String(revoked.error.status));
  } catch (error) {
    console.error("MCP reconnect: approval not taken back", error instanceof Error ? error.message : "unknown");
  }
}
