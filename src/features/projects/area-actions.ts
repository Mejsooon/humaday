"use server";

import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";

import { SAVE_ERROR } from "@/features/pages/messages";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import type { Area } from "./model";
import { areaInputSchema, areaUndoSchema, idSchema, AREA_TAKEN } from "./schemas";

const AREA_NOT_FOUND = "Nie znaleziono obszaru.";

async function authenticate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// Undoing a change = saveArea with `before`, undoing a new area = deleteArea(id, null). newId: the id of a new area in a
// browser that already shows it; saving it again with the same one adds nothing.
export async function saveArea(i: { id: string | null; name: string }, newId?: string): Promise<ActionResult & { id?: string; before?: Area }> {
  const { supabase, userId } = await authenticate();
  const parsed = areaInputSchema.safeParse(i);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const { id, name } = parsed.data;

  if (id === null) {
    if (newId !== undefined && !idSchema.safeParse(newId).success) return { ok: false, message: SAVE_ERROR };
    const { data: last, error: positionError } = await supabase.from("project_areas").select("position").eq("user_id", userId).order("position", { ascending: false }).limit(1).maybeSingle();
    if (positionError) return { ok: false, message: SAVE_ERROR };
    const { data, error } = await supabase
      .from("project_areas")
      .insert({ ...(newId !== undefined && { id: newId }), user_id: userId, name, position: (last?.position ?? -1) + 1 })
      .select("id")
      .single();
    if (error?.code === "23505" && newId !== undefined) {
      const saved = await supabase.from("project_areas").select("id").eq("id", newId).eq("user_id", userId).maybeSingle();
      if (saved.error) return { ok: false, message: SAVE_ERROR };
      if (saved.data) {
        refreshApp();
        return { ok: true, id: newId };
      }
    }
    if (error || !data) return { ok: false, message: error?.code === "23505" ? AREA_TAKEN : SAVE_ERROR };
    refreshApp();
    return { ok: true, id: data.id };
  }

  const { data: saved, error: readError } = await supabase.from("project_areas").select("id, name").eq("id", id).eq("user_id", userId).maybeSingle();
  if (readError) return { ok: false, message: SAVE_ERROR };
  if (!saved) return { ok: false, message: AREA_NOT_FOUND };
  const { data, error } = await supabase.from("project_areas").update({ name }).eq("id", id).eq("user_id", userId).select("id").maybeSingle();
  if (error) return { ok: false, message: error.code === "23505" ? AREA_TAKEN : SAVE_ERROR };
  if (!data) return { ok: false, message: AREA_NOT_FOUND };
  refreshApp();
  return { ok: true, id, before: { id: saved.id, name: saved.name } };
}

// to: where the projects go; null only for an area without live projects. An area that is already gone is a success
// without `undo`: the delete is repeated when its first answer got lost.
export async function deleteArea(id: string, to: string | null): Promise<ActionResult & { undo?: Json }> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: AREA_NOT_FOUND };
  if (to !== null) {
    // The database rejects a wrong target only when it moves a project; it would silently delete an empty last area
    if (to === id || !idSchema.safeParse(to).success) return { ok: false, message: "Wybierz obszar z listy." };
    const target = await supabase.from("project_areas").select("id").eq("id", to).eq("user_id", userId).maybeSingle();
    if (target.error) return { ok: false, message: SAVE_ERROR };
    if (!target.data) return { ok: false, message: "Wybierz obszar z listy." };
  }
  const { data, error } = await supabase.rpc("delete_project_area", { p_id: id, p_to: to });
  if (error) {
    if (error.message === "area_not_found") {
      // The moved projects have versions that only fresh data can tell
      refreshApp();
      return { ok: true };
    }
    const messages: Record<string, string> = {
      area_not_empty: "Ten obszar ma projekty. Wybierz, dokąd je przenieść.",
      last_area: "Ostatniego obszaru nie da się usunąć.",
    };
    return { ok: false, message: messages[error.message] ?? SAVE_ERROR };
  }
  refreshApp();
  return { ok: true, undo: data };
}

export async function undoDeleteArea(undo: Json): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  const parsed = areaUndoSchema.safeParse(undo);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("undo_delete_project_area", { p_undo: undo });
  if (error?.code === "23505") {
    // Already undone, or the name was taken in the meantime
    const saved = await supabase.from("project_areas").select("id").eq("id", parsed.data.area.id).eq("user_id", userId).maybeSingle();
    if (saved.error) return { ok: false, message: SAVE_ERROR };
    if (saved.data) {
      refreshApp();
      return { ok: true };
    }
  }
  if (error) return { ok: false, message: error.code === "23505" ? `Nie można cofnąć: obszar „${parsed.data.area.name}” już jest.` : SAVE_ERROR };
  refreshApp();
  return { ok: true };
}
