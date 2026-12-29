"use server";

// Trash: habits and blocks from snapshots, expenses of trips, the restore log and emptying. The modules' own actions restore
// the rest.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { idSchema } from "@/features/calendar/schemas";
import { limitResult } from "@/features/plan/limits";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
const NOT_IN_TRASH = "Tej pozycji nie ma już w Koszu.";
const REFUND_TOO_BIG = "Zwroty tej rezerwacji byłyby większe niż jej wpłaty. Najpierw usuń albo zmniejsz zwrot.";

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// A habit and a block return to /dzis, the calendar and the sidebar, so the whole layout is refreshed
export async function restoreTrashItem(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NOT_IN_TRASH };
  const { error } = await supabase.rpc("restore_trash_item", { p_id: id });
  if (error) return limitResult(error) ?? { ok: false, message: error.code === "P0002" ? NOT_IN_TRASH : SAVE_ERROR };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function trashBlock(id: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("trash_block", { p_id: id });
  if (error) return { ok: false, message: SAVE_ERROR };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteTrashItem(id: string): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NOT_IN_TRASH };
  const { data, error } = await supabase.from("trash_items").delete().eq("id", id).eq("user_id", userId).select("id");
  if (error) return { ok: false, message: SAVE_ERROR };
  if (data.length === 0) return { ok: false, message: NOT_IN_TRASH };
  revalidatePath("/ustawienia/kosz");
  return { ok: true };
}

async function setTransactionDeleted(id: string, deletedAt: string | null, changes: { point_id?: null; outside?: false } = {}): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.from("money_transactions").update({ deleted_at: deletedAt, ...changes }).eq("id", id).eq("user_id", userId);
  // The database guards that booking refunds do not exceed the payments
  if (error) return { ok: false, message: error.message === "refund_too_big" ? REFUND_TOO_BIG : SAVE_ERROR };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function trashTransaction(id: string): Promise<ActionResult> {
  return setTransactionDeleted(id, new Date().toISOString());
}

export async function restoreTransaction(id: string): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: SAVE_ERROR };
  const { data: row, error } = await supabase.from("money_transactions").select("point_id, trips(deleted_at)").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) return { ok: false, message: SAVE_ERROR };
  // Of an old trip kept outside the month: a permanent deletion of the trip would also erase what the month shows
  const ownExpense = row?.trips && row.trips.deleted_at !== null ? { outside: false as const } : {};
  if (!row?.point_id) return setTransactionDeleted(id, null, ownExpense);
  // The point may have been paid again since: it has one payment, so this one becomes another expense of the trip
  const paid = await supabase.from("money_transactions").select("id").eq("point_id", row.point_id).eq("user_id", userId).is("deleted_at", null).neq("id", id).limit(1);
  if (paid.error) return { ok: false, message: SAVE_ERROR };
  return setTransactionDeleted(id, null, { ...ownExpense, ...(paid.data.length > 0 && { point_id: null }) });
}

export async function deleteTransactionForever(id: string): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NOT_IN_TRASH };
  const { data, error } = await supabase
    .from("money_transactions")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .not("deleted_at", "is", null)
    .is("renewal_date", null)
    .select("id");
  if (error) return { ok: false, message: SAVE_ERROR };
  if (data.length === 0) return { ok: false, message: NOT_IN_TRASH };
  revalidatePath("/ustawienia/kosz");
  return { ok: true };
}

// The restore log for the "Przywrócone" count; its error does not break the restore
export async function noteRestore(title: string): Promise<{ id: string | null }> {
  const { supabase, userId } = await requireUser();
  const name = z.string().trim().min(1).safeParse(title);
  if (!name.success) return { id: null };
  const { data } = await supabase.from("trash_restores").insert({ user_id: userId, title: name.data.slice(0, 300) }).select("id").maybeSingle();
  revalidatePath("/ustawienia/kosz");
  return { id: data?.id ?? null };
}

export async function forgetRestore(id: string): Promise<void> {
  const { supabase, userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return;
  await supabase.from("trash_restores").delete().eq("id", id).eq("user_id", userId);
  revalidatePath("/ustawienia/kosz");
}

// before: the moment the screen loaded, so something deleted later in another tab stays
export async function emptyTrash(before: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!z.iso.datetime({ offset: true }).safeParse(before).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("empty_trash", { p_before: before });
  if (error) return { ok: false, message: "Nie udało się opróżnić kosza. Spróbuj ponownie." };
  revalidatePath("/ustawienia/kosz");
  revalidatePath("/ustawienia/ogolne");
  return { ok: true };
}
