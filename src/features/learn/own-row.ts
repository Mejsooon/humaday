import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

// Tells a repeated save (the first try worked and only its answer was lost) from a row that is really missing
export async function ownRow(
  supabase: SupabaseClient<Database>,
  table: "learn_books" | "learn_genres" | "learn_terms" | "learn_courses",
  userId: string,
  id: string,
): Promise<{ deleted: boolean } | null | "error"> {
  const { data, error } = await supabase.from(table).select("id, deleted_at").eq("id", id).eq("user_id", userId).maybeSingle();
  return error ? "error" : data && { deleted: data.deleted_at !== null };
}
