"use server";

import { redirect, unstable_rethrow } from "next/navigation";

import { idSchema } from "@/features/calendar/schemas";
import { PROGRAM_CLIENT_ID } from "@/features/desktop-ai/consent";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const FAILED = { ok: false, message: "Nie udało się rozłączyć. Spróbuj ponownie." } as const;

// Works also while MCP is off. Ends the app, not only this row: connecting again in another window puts a new row in
// its place, and "Rozłącz" on the old screen must not leave that one open.
export async function disconnectApp(id: string): Promise<ActionResult> {
  if (!idSchema.safeParse(id).success) return FAILED;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/logowanie");
    const known = await supabase.from("mcp_connections").select("client_name").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (!known.data) return FAILED;
    // From here the database refuses every call of the app
    const { data, error } = await supabase.from("mcp_connections").update({ ended_at: new Date().toISOString() }).eq("client_name", known.data.client_name).eq("user_id", user.id).is("ended_at", null).select("client_id");
    if (error) return FAILED;
    // Also ends its session in Supabase. When this fails, the next attempt to connect takes the approval back
    for (const { client_id: clientId } of data) {
      // The desktop app uses the session of the person, so there is no approval
      if (clientId === PROGRAM_CLIENT_ID) continue;
      const revoked = await supabase.auth.oauth.revokeGrant({ clientId }).catch(() => null);
      if (!revoked || revoked.error) console.error("MCP disconnect: approval not taken back", revoked?.error?.status);
    }
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    console.error("MCP disconnect", error instanceof Error ? error.message : "unknown");
    return FAILED;
  }
}
