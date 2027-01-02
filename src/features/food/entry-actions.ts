"use server";

import { refreshApp } from "@/lib/refresh-app";
import { addDays } from "@/features/calendar/view-range";
import type { ActionResult } from "@/lib/action-result";
import type { Json } from "@/types/database";
import { SAVE_ERROR, ensureProducts, authenticate } from "./food-db";
import { loadCatalog, loadEntries, loadFoodProfile, toEntryRow } from "./load-food";
import { applyOps, foodIndex, MAX_DAYS_BACK, MAX_WEEKS_AHEAD, weekDays, type EntryOp } from "./model";
import { idSchema, opsSchema, shoppingSchema } from "./schemas";

// Every plate and plan change: add, tick, amount, move, copy and delete. All or nothing.
export async function changeEntries(ops: EntryOp[]): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  const parsed = opsSchema.safeParse(ops);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };

  const id = await ensureProducts(supabase, userId, parsed.data.flatMap((o) => (o.op === "add" && o.productId ? [o.productId] : [])));
  if (!id) return { ok: false, message: SAVE_ERROR };
  const changes = parsed.data.map((o) => (o.op === "add" && o.productId ? { ...o, productId: id.get(o.productId) ?? o.productId } : o)) as EntryOp[];

  try {
    const { today, weekStart } = await loadFoodProfile(supabase, userId);
    const [catalog, entries] = await Promise.all([
      loadCatalog(supabase, userId),
      loadEntries(supabase, userId, addDays(today, -MAX_DAYS_BACK), weekDays(today, weekStart, MAX_WEEKS_AHEAD)[6]),
    ]);
    // A new entry only from a live recipe or product
    const live = foodIndex({ ...catalog, gone: { products: [], recipes: [] } });
    if (changes.some((o) => o.op === "add" && !(o.recipeId ? live.recipes.has(o.recipeId) : live.products.has(o.productId ?? ""))))
      return { ok: false, message: "Tego przepisu albo produktu już nie ma." };
    const result = applyOps(entries, changes, { today, weekStart, index: foodIndex(catalog), now: new Date().toISOString(), newId: () => crypto.randomUUID() });
    if (!result.ok) return result;
    const { error } = await supabase.rpc("food_apply_entries", { p_upsert: result.upsert.map(toEntryRow) as unknown as Json, p_delete: result.remove });
    if (error) return { ok: false, message: SAVE_ERROR };
    refreshApp();
    return { ok: true };
  } catch {
    return { ok: false, message: SAVE_ERROR };
  }
}

// "Mam w domu" and "Kupione". boughtQty: the amount needed at purchase time; 0 = unticked.
export async function setShopping(selected: string, change: { atHome?: boolean; boughtQty?: number }): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  const parsed = shoppingSchema.safeParse(change);
  const idMap = await ensureProducts(supabase, userId, [selected]);
  const productId = idMap?.get(selected) ?? selected;
  if (!parsed.success || !idMap || !idSchema.safeParse(productId).success) return { ok: false, message: SAVE_ERROR };
  const { data: previous, error } = await supabase.from("food_shopping").select("*").eq("user_id", userId).eq("product_id", productId).maybeSingle();
  if (error) return { ok: false, message: SAVE_ERROR };
  const { atHome, boughtQty } = parsed.data;
  const { error: saveError } = await supabase.from("food_shopping").upsert(
    {
      product_id: productId,
      at_home: atHome ?? previous?.at_home ?? false,
      bought_qty: boughtQty ?? previous?.bought_qty ?? 0,
      bought_at: boughtQty === undefined ? (previous?.bought_at ?? null) : boughtQty > 0 ? new Date().toISOString() : null,
    },
    { onConflict: "user_id,product_id" },
  );
  if (saveError) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true };
}
