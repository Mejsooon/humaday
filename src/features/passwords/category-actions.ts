"use server";

import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";
import { z } from "zod";

import { SAVE_ERROR } from "@/features/pages/messages";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

const CATEGORY_NOT_FOUND = "Nie znaleziono kategorii.";
const CATEGORY_TAKEN = "Taka kategoria już jest.";
// Messages for SQL functions (raise exception 'code')
const MESSAGES: Record<string, string> = {
  category_not_found: CATEGORY_NOT_FOUND,
  category_name: "Wpisz nazwę kategorii.",
  category_taken: CATEGORY_TAKEN,
  too_many_categories: "Masz już maksymalną liczbę kategorii (100).",
  last_category: "Ostatniej kategorii nie da się usunąć.",
  category_not_empty: "Ta kategoria ma hasła. Wybierz, dokąd je przenieść.",
};

// An option id is a uuid, but old options may have had other ones
const idSchema = z.string().min(1).max(100);
// JS trim also removes tabs and hard spaces, which SQL (btrim) does not; length in characters, like char_length
const nameSchema = z
  .string()
  .trim()
  .min(1, MESSAGES.category_name)
  .refine((n) => [...n].length <= 30, "Nazwa kategorii może mieć maksymalnie 30 znaków.");

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase };
}

// A new category (id null) or a rename
export async function saveCategory(i: { id: string | null; name: string }): Promise<ActionResult & { id?: string }> {
  const { supabase } = await requireUser();
  const parsed = z.object({ id: idSchema.nullable(), name: nameSchema }).safeParse(i);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const { id, name } = parsed.data;

  const { data, error } = await supabase.rpc("save_password_category", { p_id: id, p_name: name });
  if (error || typeof data !== "string") return { ok: false, message: MESSAGES[error?.message ?? ""] ?? SAVE_ERROR };
  refreshApp();
  return { ok: true, id: data };
}

// to: where to move the entries; null only for a category without live entries (those in the trash go to "Prywatne")
export async function deleteCategory(id: string, to: string | null): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, message: CATEGORY_NOT_FOUND };
  if (to !== null && (to === id || !idSchema.safeParse(to).success)) return { ok: false, message: "Wybierz kategorię z listy." };
  const { error } = await supabase.rpc("delete_password_category", { p_id: id, p_to: to });
  if (error) return { ok: false, message: MESSAGES[error.message] ?? SAVE_ERROR };
  refreshApp();
  return { ok: true };
}
