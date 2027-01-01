"use server";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

const idsSchema = z.array(z.uuid()).min(1).max(100);

export async function markRead(ids: string[]): Promise<{ ok: boolean }> {
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .in("id", parsed.data)
    .is("read_at", null);
  return { ok: !error };
}

// `until`: when the newest entry on the list was created; one that came later stays
export async function deleteAll(until: string): Promise<{ ok: boolean }> {
  const parsed = z.iso.datetime({ offset: true }).safeParse(until);
  if (!parsed.success) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_notifications", { p_until: parsed.data });
  return { ok: !error };
}
