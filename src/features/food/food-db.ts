// Shared by the Food actions: session and library products.
import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";

import type { LimitKind } from "@/features/plan/limits";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { FOOD_LIBRARY } from "./library";

export const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
export type Saved<U> = { ok: true; undo: U } | { ok: false; message: string; limit?: LimitKind };

export async function authenticate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// For a repeated save whose first answer was lost: whether its work is already done
export async function rowState(supabase: SupabaseClient<Database>, userId: string, table: "food_products" | "food_recipes", id: string): Promise<"live" | "trashed" | "none" | "error"> {
  const { data, error } = await supabase.from(table).select("deleted_at").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) return "error";
  return !data ? "none" : data.deleted_at === null ? "live" : "trashed";
}

// "lib:<key>" → the user's product id. A library product is saved on first use; null = error.
export async function ensureProducts(supabase: SupabaseClient<Database>, userId: string, ids: string[]): Promise<Map<string, string> | null> {
  const result = new Map<string, string>();
  const libraryItems = [...new Set(ids)].filter((id) => id.startsWith("lib:")).map((id) => FOOD_LIBRARY.find((l) => `lib:${l.key}` === id));
  if (libraryItems.some((l) => !l)) return null;
  let missing = libraryItems.map((l) => l!);
  // Second attempt: another tab just added the product, or the user already has their own with this name
  for (let attempt = 0; attempt < 2 && missing.length; attempt++) {
    const { data, error } = await supabase.from("food_products").select("id, name, library_key").eq("user_id", userId).is("deleted_at", null).order("id").range(0, 999);
    if (error) return null;
    for (const l of missing) {
      const existing = data.find((p) => p.library_key === l.key) ?? data.find((p) => p.name.trim().toLowerCase() === l.name.toLowerCase());
      if (existing) result.set(`lib:${l.key}`, existing.id);
    }
    missing = missing.filter((l) => !result.has(`lib:${l.key}`));
    if (!missing.length) break;
    const { data: created, error: insertError } = await supabase
      .from("food_products")
      .insert(missing.map((l) => ({ library_key: l.key, name: l.name, unit: l.unit, kcal: l.kcal, protein: l.p, fat: l.f, carbs: l.c, measure: l.measure, measure_weight: l.weight, aisle: l.aisle })))
      .select("id, library_key");
    if (insertError && insertError.code !== "23505") return null;
    for (const p of created ?? []) result.set(`lib:${p.library_key}`, p.id);
    missing = missing.filter((l) => !result.has(`lib:${l.key}`));
  }
  return missing.length ? null : result;
}
