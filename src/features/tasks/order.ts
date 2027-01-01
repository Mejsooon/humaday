import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Db = SupabaseClient<Database>;

// `date` is the original date of the occurrence. After a failed read the time of creation still keeps the order.
export async function endOfList(supabase: Db, blockId: string, date: string): Promise<number> {
  const { data } = await supabase
    .from("tasks")
    .select("position")
    .eq("block_id", blockId)
    .eq("occurrence_date", date)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.position ?? -1) + 1;
}

// Tasks that already are in the block go to the end of its list, in the given order. Errors are ignored: the tasks are
// in the right block, and only their order is off.
export async function moveToEnd(supabase: Db, blockId: string, date: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const first = await endOfList(supabase, blockId, date);
  await Promise.all(ids.map((id, i) => supabase.from("tasks").update({ position: first + i }).eq("id", id)));
}
