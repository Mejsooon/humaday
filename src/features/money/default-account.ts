import type { SupabaseClient } from "@supabase/supabase-js";

import type { IsoDate } from "@/components/controls/calendar-math";
import type { Database } from "@/types/database";

// The database needs an account on every expense. Nobody chooses one any more, so it is always the default one. Creates
// the starting set (accounts and categories) on the first use. A database error throws.
export async function defaultAccount(supabase: SupabaseClient<Database>, userId: string, today: IsoDate): Promise<string | null> {
  const { error: startError } = await supabase.rpc("ensure_money", { p_month: `${today.slice(0, 7)}-01` });
  if (startError) throw new Error(startError.message);
  const { data, error } = await supabase.from("money_settings").select("default_account_id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.default_account_id ?? null;
}
