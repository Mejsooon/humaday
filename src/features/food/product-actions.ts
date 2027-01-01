"use server";

import { refreshApp } from "@/lib/refresh-app";
import type { ActionResult } from "@/lib/action-result";
import { SAVE_ERROR, authenticate, rowState, type Saved } from "./food-db";
import { FOOD_LIBRARY, guessAisle } from "./library";
import { toProduct } from "./load-food";
import { idSchema, productInputSchema, type ProductInput } from "./schemas";

const PRODUCT_NOT_FOUND = "Nie znaleziono produktu.";
const NAME_TAKEN = "Ten produkt już jest w bazie.";

// Previous values; null = the row was created in this action (a new product or the first change of a library one)
export type ProductSaveUndo = { id: string; before: ProductInput | null };

// id: null = new, "lib:<key>" = edited library product, uuid = own. `recipes`: how many recipes were recomputed.
// newId: the id of a new row when the caller has to know it before the save.
export async function saveProduct(selected: string | null, input: ProductInput, newId?: string): Promise<Saved<ProductSaveUndo> & { id?: string; recipes?: number }> {
  const { supabase, userId } = await authenticate();
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  if (newId !== undefined && !idSchema.safeParse(newId).success) return { ok: false, message: SAVE_ERROR };
  const p = parsed.data;
  const row = { name: p.name, unit: p.unit, kcal: p.kcal, protein: p.p, fat: p.f, carbs: p.c, measure: p.measure, measure_weight: p.weight, ...(p.aisle && { aisle: p.aisle }) };
  let id = selected;
  const previousEntries = id?.startsWith("lib:") ? FOOD_LIBRARY.find((l) => `lib:${l.key}` === id) : undefined;
  if (previousEntries) {
    // The product may already be in the database (e.g. "do dziś" a moment ago), while the dialog still knows the
    // library key
    const { data, error } = await supabase.from("food_products").select("id").eq("user_id", userId).eq("library_key", previousEntries.key).is("deleted_at", null).maybeSingle();
    if (error) return { ok: false, message: SAVE_ERROR };
    // Under this id = a repeated save whose first answer was lost
    if (data && data.id === newId) {
      refreshApp();
      return { ok: true, id: data.id, recipes: 0, undo: { id: data.id, before: null } };
    }
    if (data) id = data.id;
  }

  if (id === null || id.startsWith("lib:")) {
    if (id !== null && !previousEntries) return { ok: false, message: PRODUCT_NOT_FOUND };
    // The library is part of the list, so its names are taken too
    if (FOOD_LIBRARY.some((l) => l.key !== previousEntries?.key && l.name.toLowerCase() === p.name.toLowerCase())) return { ok: false, message: NAME_TAKEN };
    const { data, error } = await supabase
      .from("food_products")
      .insert({ ...(newId && { id: newId }), library_key: previousEntries?.key ?? null, aisle: previousEntries?.aisle ?? guessAisle(p.name), ...row })
      .select("id")
      .single();
    if (error) {
      // Any error, not only 23505: the row limit is checked before the duplicate id
      const saved = newId === undefined ? "none" : await rowState(supabase, userId, "food_products", newId);
      if (newId !== undefined && saved === "live") {
        refreshApp();
        return { ok: true, id: newId, recipes: 0, undo: { id: newId, before: null } };
      }
      if (saved === "error") return { ok: false, message: SAVE_ERROR };
      if (error.message.includes("row_limit")) return { ok: false, message: "Możesz mieć najwyżej 2000 własnych produktów." };
      return { ok: false, message: error.code === "23505" ? NAME_TAKEN : SAVE_ERROR };
    }
    refreshApp();
    return { ok: true, id: data.id, recipes: 0, undo: { id: data.id, before: null } };
  }

  if (!idSchema.safeParse(id).success) return { ok: false, message: PRODUCT_NOT_FOUND };
  const [previousRes, usageRes] = await Promise.all([
    supabase.from("food_products").select("*").eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle(),
    // Recipes in the Trash too: after a restore an ingredient in a measure must have its weight
    supabase.from("food_recipe_items").select("in_measure, food_recipes!inner(deleted_at)").eq("product_id", id).eq("user_id", userId).range(0, 999),
  ]);
  if (previousRes.error || usageRes.error) return { ok: false, message: SAVE_ERROR };
  if (!previousRes.data) return { ok: false, message: PRODUCT_NOT_FOUND };
  const measureWeight = usageRes.data.filter((u) => u.in_measure).length;
  if (p.measure === null && measureWeight) return { ok: false, message: `Tej miary używają przepisy (${measureWeight}). Możesz ją zmienić na inną, ale nie usunąć.` };
  const { error } = await supabase
    .from("food_products")
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return { ok: false, message: error.code === "23505" ? NAME_TAKEN : SAVE_ERROR };
  refreshApp();
  const previous = toProduct(previousRes.data);
  return {
    ok: true,
    id,
    recipes: usageRes.data.filter((u) => !u.food_recipes.deleted_at).length,
    undo: { id, before: { name: previous.name, unit: previous.unit, ...previous.per100, measure: previous.measure, weight: previous.weight, aisle: previous.aisle } },
  };
}

export async function undoSaveProduct(u: ProductSaveUndo): Promise<ActionResult> {
  if (u.before) {
    const result = await saveProduct(u.id, u.before);
    return result.ok ? { ok: true } : result;
  }
  const result = await deleteProduct(u.id);
  // Not found = a repeated undo
  return result.ok || result.message === PRODUCT_NOT_FOUND ? deleteProductForever(u.id) : result;
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: PRODUCT_NOT_FOUND };
  const { error } = await supabase.rpc("delete_food_product", { p_id: id });
  if (error) {
    if (error.code === "23503") return { ok: false, message: "Produkt jest w przepisie albo w planie. Najpierw usuń go stamtąd (także z przepisów w Koszu)." };
    if (error.code !== "P0002") return { ok: false, message: SAVE_ERROR };
    const state = await rowState(supabase, userId, "food_products", id);
    if (state === "trashed") {
      refreshApp();
      return { ok: true };
    }
    return { ok: false, message: state === "none" ? PRODUCT_NOT_FOUND : SAVE_ERROR };
  }
  refreshApp();
  return { ok: true };
}

export async function restoreProduct(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: PRODUCT_NOT_FOUND };
  const { data, error } = await supabase.from("food_products").update({ deleted_at: null }).eq("id", id).eq("user_id", userId).select("id");
  if (error) return { ok: false, message: error.code === "23505" ? NAME_TAKEN : SAVE_ERROR };
  if (!data.length) return { ok: false, message: PRODUCT_NOT_FOUND };
  refreshApp();
  return { ok: true };
}

export async function deleteProductForever(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: PRODUCT_NOT_FOUND };
  const { error } = await supabase.from("food_products").delete().eq("id", id).eq("user_id", userId).not("deleted_at", "is", null);
  if (error) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true };
}
