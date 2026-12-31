"use server";

// Expenses and their categories. Deleting an expense and bringing it back are in settings/trash-actions; payments of
// trips are written only in Travel, and renewals only by renewals-sync.
import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { todayIso, type IsoDate } from "@/components/controls/calendar-math";
import { SAVE_ERROR } from "@/features/pages/messages";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { safeTimezone } from "@/lib/time/timezones";
import type { Database, Json } from "@/types/database";
import { defaultAccount } from "./default-account";
import { FIXED_NAME, toCents } from "./model";
import { categoryInputSchema, categoryUndoSchema, expenseInputSchema, idSchema, INVALID_DATE } from "./schemas";

export type ExpenseInput = z.input<typeof expenseInputSchema>;
type Db = SupabaseClient<Database>;
type Failure = { ok: false; message: string };

const NO_EXPENSE = "Nie ma już takiego wydatku.";
const CATEGORY_TAKEN = "Taka kategoria już jest.";

async function authenticate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// null on a read error: the action then returns an error instead of counting in the server's time zone
async function todayFor(supabase: Db, userId: string): Promise<IsoDate | null> {
  const { data, error } = await supabase.from("profiles").select("timezone").eq("user_id", userId).maybeSingle();
  return error ? null : todayIso(safeTimezone(data?.timezone));
}

// keptCategory: the one the edited expense already has. Only that one may be "Subskrypcje" or "Podróże", because those
// two are filled by their own screens.
async function checkExpense(supabase: Db, userId: string, input: ExpenseInput, keptCategory: string | null) {
  const parsed = expenseInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const { amount, date, description, categoryId } = parsed.data;
  const [today, category] = await Promise.all([
    todayFor(supabase, userId),
    supabase.from("money_categories").select("system_key").eq("user_id", userId).eq("id", categoryId).is("deleted_at", null).maybeSingle(),
  ]);
  if (today === null || category.error) return { ok: false as const, message: SAVE_ERROR };
  if (date > today) return { ok: false as const, message: INVALID_DATE };
  const key = category.data?.system_key;
  if (!category.data || (categoryId !== keptCategory && (key === "fixed" || key === "trip"))) return { ok: false as const, message: "Wybierz kategorię." };
  return { ok: true as const, today, columns: { date, description, amount: amount / 100, category_id: categoryId } };
}

// `id` from the browser: sending the same expense again does not add it twice
export async function addExpense(input: ExpenseInput, id?: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (id !== undefined && !idSchema.safeParse(id).success) return { ok: false, message: SAVE_ERROR };
  const checked = await checkExpense(supabase, userId, input, null);
  if (!checked.ok) return checked;
  const account = await defaultAccount(supabase, userId, checked.today).catch(() => null);
  if (account === null) return { ok: false, message: SAVE_ERROR };
  const { data, error } = await supabase
    .from("money_transactions")
    .insert({ ...(id && { id }), user_id: userId, kind: "expense", account_id: account, ...checked.columns })
    .select("id")
    .single();
  if (id && error?.code === "23505") {
    // The first try did save it and only its answer was lost
    const { data: earlier } = await supabase.from("money_transactions").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
    if (!earlier) return { ok: false, message: SAVE_ERROR };
    refreshApp();
    return { ok: true, id };
  }
  if (error || !data) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true, id: data.id };
}

// Undo = saving `before` with isUndo: an old expense may go back to "Subskrypcje" or "Podróże", which nobody can pick
export async function updateExpense(id: string, input: ExpenseInput, isUndo = false): Promise<ActionResult & { before?: ExpenseInput }> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_EXPENSE };
  const { data: stored, error: readError } = await supabase
    .from("money_transactions")
    .select("date, description, amount, category_id, renewal_date, trips(deleted_at)")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("kind", "expense")
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) return { ok: false, message: SAVE_ERROR };
  if (!stored || stored.amount < 0) return { ok: false, message: NO_EXPENSE };
  if (stored.renewal_date !== null) return { ok: false, message: "Odnowienie zmienia się w Subskrypcjach." };
  if (stored.trips?.deleted_at === null) return { ok: false, message: "Wydatek wyjazdu zmienia się w Podróżach." };
  const checked = await checkExpense(supabase, userId, input, isUndo ? input.categoryId : stored.category_id);
  if (!checked.ok) return checked;
  const { error } = await supabase.from("money_transactions").update(checked.columns).eq("id", id).eq("user_id", userId);
  if (error) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true, before: { amount: toCents(stored.amount), date: stored.date, description: stored.description, categoryId: stored.category_id ?? "" } };
}

// Undo of adding and copying: gone at once, without the trash
export async function discardExpense(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.from("money_transactions").delete().eq("id", id).eq("user_id", userId).is("renewal_date", null).is("trip_id", null);
  if (error) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true };
}

// The function also saves a monthly limit, which the app no longer has: the stored one goes back in, so nothing changes
async function storedLimit(supabase: Db, userId: string, categoryId: string, month: string): Promise<{ amount: number | null } | Failure> {
  const { data, error } = await supabase
    .from("money_limits")
    .select("amount")
    .eq("user_id", userId)
    .eq("category_id", categoryId)
    .lte("month", month)
    .order("month", { ascending: false })
    .limit(1);
  return error ? { ok: false, message: SAVE_ERROR } : { amount: data[0]?.amount ?? null };
}

// The database does not change the names of built-in categories
export async function saveCategory(i: { id?: string; name: string; color: string }): Promise<ActionResult & { undo?: Json }> {
  const { supabase, userId } = await authenticate();
  const parsed = categoryInputSchema.safeParse(i);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const input = parsed.data;
  const today = await todayFor(supabase, userId);
  if (today === null) return { ok: false, message: SAVE_ERROR };
  const month = `${today.slice(0, 7)}-01`;
  let limit: number | null = null;
  if (input.id === undefined) {
    // The database keeps this category under its former name
    if (input.name.toLowerCase() === FIXED_NAME.toLowerCase()) return { ok: false, message: CATEGORY_TAKEN };
    // The starting set first: "Inne" has to exist before a new one takes its place
    const ready = await defaultAccount(supabase, userId, today).then(() => true, () => false);
    if (!ready) return { ok: false, message: SAVE_ERROR };
  } else {
    const stored = await storedLimit(supabase, userId, input.id, month);
    if ("ok" in stored) return stored;
    limit = stored.amount;
  }
  const { data, error } = await supabase.rpc("save_money_category", { p_id: input.id ?? null, p_name: input.name, p_color: input.color, p_limit: limit, p_month: month });
  if (error) return { ok: false, message: error.code === "23505" ? CATEGORY_TAKEN : SAVE_ERROR };
  refreshApp();
  return { ok: true, id: (data as { id: string }).id, undo: data };
}

export async function undoCategory(undo: Json): Promise<ActionResult> {
  const { supabase } = await authenticate();
  if (!categoryUndoSchema.safeParse(undo).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("undo_money_category", { p_undo: undo });
  if (error) {
    if (error.code === "23503") return { ok: false, message: "Nie można cofnąć: są już z nią wydatki." };
    return { ok: false, message: error.code === "23505" ? CATEGORY_TAKEN : SAVE_ERROR };
  }
  refreshApp();
  return { ok: true };
}

// Expenses move to toId; moved goes back to restoreCategory
export async function deleteCategory(id: string, toId: string): Promise<ActionResult & { moved?: string[] }> {
  const { supabase } = await authenticate();
  if (!idSchema.safeParse(id).success || !idSchema.safeParse(toId).success) return { ok: false, message: SAVE_ERROR };
  const { data, error } = await supabase.rpc("delete_money_category", { p_id: id, p_to: toId });
  if (error) {
    if (error.message === "category_not_deletable") return { ok: false, message: "Tej kategorii nie można usunąć." };
    return { ok: false, message: error.message === "category_target" ? "Wybierz inną kategorię dla wydatków." : SAVE_ERROR };
  }
  refreshApp();
  return { ok: true, moved: data };
}

export async function restoreCategory(id: string, moved: string[], fromId: string): Promise<ActionResult> {
  const { supabase } = await authenticate();
  if (!idSchema.safeParse(id).success || !idSchema.safeParse(fromId).success || !z.array(idSchema).safeParse(moved).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("restore_money_category", { p_id: id, p_moved: moved, p_from: fromId });
  if (error) return { ok: false, message: error.code === "23505" ? CATEGORY_TAKEN : SAVE_ERROR };
  refreshApp();
  return { ok: true };
}
