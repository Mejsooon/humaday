import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";
import { isPlan, type Plan } from "./limits";

// undefined = unknown (an error or a database before the migration); the card and the badge are hidden then
export async function loadPlan(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<Plan | undefined> {
  const { data } = await supabase.from("profiles").select("plan").eq("user_id", userId).maybeSingle();
  return isPlan(data?.plan) ? data.plan : undefined;
}

// false on an error or a database before the assistant migration (the column is missing)
export async function loadAssistantEnabled(supabase: SupabaseClient<Database>, userId: string): Promise<boolean> {
  const { data } = await supabase.from("profiles").select("assistant_enabled").eq("user_id", userId).maybeSingle();
  return data?.assistant_enabled === true;
}
