"use server";

import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";
import { z } from "zod";

import { limitResult, type LimitKind } from "@/features/plan/limits";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import type { DocBlock, MoveAnswer } from "./doc-model";
import { normalizeValue } from "./fields";
import type { CellValue, PageField } from "./fields";
import { NOT_MOVED } from "./catalog";
import { loadRowContent, type LoadedDatabase } from "./load-page";
import { DATABASE_GONE, MOVE_CHANGED, MOVE_FAILED, PAGE_CHANGED, PAGE_GONE, ROW_GONE, SAVE_ERROR, TOO_MANY_OPTIONS } from "./messages";
import { type StoredSettings } from "./page-model";
import { databasePatchSchema, databaseStartSchema, idSchema, pageBodySchema, missingColumnsSchema, pageIconSchema, pagePatchSchema, refsSchema, rowIdsSchema, type MissingColumn } from "./schemas";

// conflict = the same content changed in another tab; stale = the page or row no longer exists
type Failure = { ok: false; message: string; code?: "conflict" | "stale"; limit?: LimitKind };
const NOT_SAVED: Failure = { ok: false, message: SAVE_ERROR };

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, user };
}


type PageStart = { title: string; icon: string; body: DocBlock[] };
const EMPTY_PAGE: PageStart = { title: "", icon: "", body: [] };

async function insertPage(parent: { pageId: string; rowId: string | null } | null, start = EMPTY_PAGE): Promise<{ ok: true; id: string } | Failure> {
  const { supabase, user } = await signedIn();
  const { data: last, error: positionError } = await supabase
    .from("pages")
    .select("position")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (positionError) return NOT_SAVED;
  const { data, error } = await supabase
    .from("pages")
    .insert({ ...start, body: start.body as unknown as Json, position: (last?.position ?? -1) + 1, parent_id: parent?.pageId ?? null, row_id: parent?.rowId ?? null })
    .select("id")
    .single();
  return error ? NOT_SAVED : { ok: true, id: data.id };
}

export async function createBlankPage(): Promise<{ ok: true; id: string } | Failure> {
  const result = await insertPage(null);
  if (result.ok) refreshApp();
  return result;
}

// The editor adds the block with its id. No refresh: the screen already knows it.
export async function createSubpage(pageId: string, rowId: string | null): Promise<{ ok: true; id: string } | Failure> {
  if (!idSchema.safeParse(pageId).success || (rowId !== null && !idSchema.safeParse(rowId).success)) return NOT_SAVED;
  return insertPage({ pageId, rowId });
}

export async function updatePage(pageId: string, patch: { title?: string; icon?: string; cover?: number | null; narrow?: boolean }): Promise<{ ok: true } | Failure> {
  const { supabase, user } = await signedIn();
  const id = idSchema.safeParse(pageId);
  const parsed = pagePatchSchema.safeParse(patch);
  if (!id.success) return NOT_SAVED;
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { error } = await supabase.from("pages").update(parsed.data).eq("id", id.data).eq("user_id", user.id);
  return error ? NOT_SAVED : { ok: true };
}

// removed / restored: databases and subpages that left the content or returned to it
export async function savePageBody(pageId: string, body: DocBlock[], version: number, removed: string[], restored: string[]): Promise<{ ok: true; version: number } | Failure> {
  const { supabase } = await signedIn();
  const id = idSchema.safeParse(pageId);
  const content = pageBodySchema.safeParse(body);
  const refs = z.tuple([refsSchema, refsSchema]).safeParse([removed, restored]);
  if (!id.success || !refs.success || !Number.isInteger(version)) return NOT_SAVED;
  if (!content.success) return { ok: false, message: content.error.issues[0].message };
  const { data, error } = await supabase.rpc("save_page_body", {
    p_page_id: id.data,
    p_body: content.data as unknown as Json,
    p_version: version,
    p_removed: refs.data[0],
    p_restored: refs.data[1],
  });
  if (error?.message === "body_conflict") return { ok: false, message: PAGE_CHANGED, code: "conflict" };
  if (error?.code === "P0002") return { ok: false, message: PAGE_GONE, code: "stale" };
  if (error || typeof data !== "number") return limitResult(error) ?? NOT_SAVED;
  return { ok: true, version: data };
}

// Subpages are not copied
export async function duplicatePage(pageId: string): Promise<{ ok: true; id: string } | Failure> {
  const { supabase, user } = await signedIn();
  if (!idSchema.safeParse(pageId).success) return NOT_SAVED;
  const { data: page } = await supabase.from("pages").select("title").eq("id", pageId).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
  if (!page) return { ok: false, message: PAGE_GONE, code: "stale" };
  const { data, error } = await supabase.rpc("duplicate_page", { p_page_id: pageId, p_title: `${(page.title || "Nowa strona").slice(0, 190)} (kopia)` });
  if (error || !data) return limitResult(error) ?? NOT_SAVED;
  refreshApp();
  return { ok: true, id: data };
}


// rowId null = the content of the page
export async function createDatabase(input: { id: string; pageId: string; rowId: string | null; fieldId: string; settings: StoredSettings }): Promise<{ ok: true } | Failure> {
  const { supabase } = await signedIn();
  const parsed = z
    .object({ id: idSchema, pageId: idSchema, rowId: idSchema.nullable(), fieldId: idSchema, settings: databaseStartSchema.shape.settings })
    .safeParse(input);
  if (!parsed.success) return NOT_SAVED;
  const d = parsed.data;
  const { error } = await supabase.rpc("create_page_database", {
    p_id: d.id,
    p_page_id: d.pageId,
    // The generated types do not allow null in function arguments
    p_row_id: d.rowId as string,
    p_content: { title: "", fresh: true, settings: d.settings } as unknown as Json,
    p_fields: [{ id: d.fieldId, name: "Nazwa", type: "text", config: {}, is_title: true }],
    p_rows: [],
  });
  return error ? (limitResult(error) ?? NOT_SAVED) : { ok: true };
}

export async function cloneDatabase(input: { from: string; id: string; pageId: string; rowId: string | null }): Promise<{ ok: true } | Failure> {
  const { supabase } = await signedIn();
  const parsed = z.object({ from: idSchema, id: idSchema, pageId: idSchema, rowId: idSchema.nullable() }).safeParse(input);
  if (!parsed.success) return NOT_SAVED;
  const d = parsed.data;
  const { error } = await supabase.rpc("clone_page_database", { p_from: d.from, p_id: d.id, p_page_id: d.pageId, p_row_id: d.rowId as string });
  return error ? (limitResult(error) ?? NOT_SAVED) : { ok: true };
}

export async function setDatabase(blockId: string, patch: { title?: string; fresh?: boolean }): Promise<{ ok: true } | Failure> {
  const { supabase, user } = await signedIn();
  const id = idSchema.safeParse(blockId);
  const parsed = databasePatchSchema.safeParse(patch);
  if (!id.success) return NOT_SAVED;
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { data: block, error: readError } = await supabase.from("page_blocks").select("content").eq("id", id.data).eq("user_id", user.id).maybeSingle();
  if (readError || !block) return NOT_SAVED;
  const { error } = await supabase
    .from("page_blocks")
    .update({ content: { ...((block.content ?? {}) as object), ...parsed.data } as Json })
    .eq("id", id.data)
    .eq("user_id", user.id);
  return error ? NOT_SAVED : { ok: true };
}

// Replaces the columns of an empty database
export async function fillDatabase(
  blockId: string,
  input: {
    title: string;
    settings: StoredSettings;
    fields: PageField[];
    columns: string[];
    rows: { id: string; parentId: string | null; position: number; cells: unknown[] }[];
  },
): Promise<{ ok: true } | Failure> {
  const { supabase } = await signedIn();
  const id = idSchema.safeParse(blockId);
  const parsed = databaseStartSchema.safeParse(input);
  if (!id.success) return NOT_SAVED;
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { title, settings, fields, columns, rows } = parsed.data;
  const orderedFields = columns.flatMap((c) => fields.find((f) => f.id === c) ?? []);
  if (orderedFields.length !== columns.length || fields.filter((f) => f.isTitle).length !== 1) return NOT_SAVED;
  const { error } = await supabase.rpc("set_page_database", {
    p_block_id: id.data,
    p_content: { title, fresh: false, settings } as unknown as Json,
    p_fields: fields.toSorted((a, b) => a.position - b.position).map((f) => ({ id: f.id, name: f.name, type: f.type, config: f.config, is_title: f.isTitle })) as unknown as Json,
    p_rows: rows.map((r) => {
      const values: Record<string, CellValue> = {};
      orderedFields.forEach((p, i) => {
        const v = normalizeValue(p, r.cells[i]);
        if (v !== null) values[p.id] = v;
      });
      return { id: r.id, parent_id: r.parentId, position: r.position, values };
    }) as Json,
  });
  if (error?.message === "database_not_empty") return { ok: false, message: "Ta baza ma już wiersze. Odśwież stronę.", code: "stale" };
  return error ? NOT_SAVED : { ok: true };
}

export async function setRowIcon(rowId: string, icon: string): Promise<{ ok: true } | Failure> {
  const { supabase, user } = await signedIn();
  const id = idSchema.safeParse(rowId);
  const parsedIcon = pageIconSchema.safeParse(icon);
  if (!id.success || !parsedIcon.success) return NOT_SAVED;
  const { data, error } = await supabase.from("page_rows").update({ icon: parsedIcon.data }).eq("id", id.data).eq("user_id", user.id).select("id");
  if (error) return NOT_SAVED;
  return data.length ? { ok: true } : { ok: false, message: ROW_GONE, code: "stale" };
}

export async function openRowContent(rowId: string): Promise<{ ok: true; databases: LoadedDatabase[]; pages: string[] } | Failure> {
  await signedIn();
  const result = await loadRowContent(rowId);
  return result ? { ok: true, ...result } : { ok: false, message: "Nie udało się wczytać treści wiersza." };
}


export type MovePage = { id: string; title: string; parentTitle: string | null };
export type MoveDatabase = { id: string; title: string; pageId: string; pageTitle: string; rows: number };

// Pages a database can be moved to
export async function listMovePages(): Promise<{ ok: true; pages: MovePage[] } | Failure> {
  const { supabase, user } = await signedIn();
  const { data, error } = await supabase.from("pages").select("id, title, parent_id").eq("user_id", user.id).eq("is_system", false).is("deleted_at", null).or(NOT_MOVED).order("position");
  if (error) return { ok: false, message: "Nie udało się wczytać stron." };
  const titles = new Map(data.map((p) => [p.id, p.title || "Nowa strona"]));
  return { ok: true, pages: data.map((p) => ({ id: p.id, title: titles.get(p.id)!, parentTitle: titles.get(p.parent_id ?? "") ?? null })) };
}

// Databases rows can be moved to, with the number of their top-level rows
export async function listMoveDatabases(): Promise<{ ok: true; databases: MoveDatabase[] } | Failure> {
  const { supabase, user } = await signedIn();
  const { data, error } = await supabase
    .from("page_blocks")
    .select("id, content, pages!inner(id, title), page_rows(count)")
    .eq("user_id", user.id)
    .eq("type", "table")
    .is("deleted_at", null)
    .eq("pages.is_system", false)
    .is("pages.deleted_at", null)
    .or(NOT_MOVED, { referencedTable: "pages" })
    .is("page_rows.deleted_at", null)
    .is("page_rows.parent_id", null)
    .order("position");
  if (error) return { ok: false, message: "Nie udało się wczytać baz." };
  return {
    ok: true,
    databases: data.map((b) => {
      const title = (b.content as { title?: unknown } | null)?.title;
      return { id: b.id, title: (typeof title === "string" && title) || "Baza danych", pageId: b.pages.id, pageTitle: b.pages.title || "Nowa strona", rows: b.page_rows[0]?.count ?? 0 };
    }),
  };
}

// version: of the document the database stands in now (page or row). targetVersion: of the target page when this screen
// shows it, so that a change from another tab is not skipped over.
export async function moveDatabaseToPage(id: string, pageId: string, version: number, targetVersion?: number): Promise<Exclude<MoveAnswer, null>> {
  const { supabase, user } = await signedIn();
  if (!idSchema.safeParse(id).success || !idSchema.safeParse(pageId).success || ![version, targetVersion ?? 0].every(Number.isInteger)) return { ok: false, message: MOVE_FAILED };
  const { data: target, error: readError } = await supabase.from("pages").select("body_version").eq("id", pageId).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
  if (readError) return { ok: false, message: MOVE_FAILED };
  if (!target) return { ok: false, message: PAGE_GONE };
  const { data, error } = await supabase.rpc("move_page_database", { p_id: id, p_page_id: pageId, p_version: version, p_target_version: targetVersion ?? target.body_version });
  if (error) {
    if (error.message === "body_conflict") return { ok: false, message: MOVE_CHANGED };
    if (error.message === "target_missing") return { ok: false, message: PAGE_GONE };
    if (error.message === "same_place") return { ok: false, message: "Ta baza już jest na tej stronie." };
    if (error.message === "target_inside") return { ok: false, message: "Ta strona leży w wierszu tej bazy. Wybierz inną." };
    if (error.code === "P0002") return { ok: false, message: DATABASE_GONE };
    if (error.code === "23514") return { ok: false, message: "Na wybranej stronie nie ma już miejsca. Wybierz inną." };
    return limitResult(error) ?? { ok: false, message: MOVE_FAILED };
  }
  refreshApp();
  const moved = data as { version: number; target_version: number; block: DocBlock };
  return { ok: true, version: moved.version, target: { version: moved.target_version, block: moved.block } };
}

// Without `choice` rows move only when all their data has a column in the target; otherwise `missing` says what does
// not. `choice.missing` is the list the person saw: the database refuses when it is no longer true.
export async function moveRowsToDatabase(
  from: string,
  to: string,
  ids: string[],
  choice?: { add: boolean; missing: MissingColumn[] },
): Promise<{ ok: true } | (Failure & { missing?: MissingColumn[] })> {
  const { supabase } = await signedIn();
  const parsed = z.object({ from: idSchema, to: idSchema, ids: rowIdsSchema, choice: z.object({ add: z.boolean(), missing: missingColumnsSchema }).optional() }).safeParse({ from, to, ids, choice });
  if (!parsed.success) return { ok: false, message: MOVE_FAILED };
  const d = parsed.data;
  const { data, error } = await supabase.rpc("move_rows_to_database", { p_from: d.from, p_to: d.to, p_ids: d.ids, p_missing: d.choice?.missing ?? null, p_add: d.choice?.add ?? true });
  if (error) {
    if (error.message === "row_missing") return { ok: false, message: ROW_GONE };
    if (error.message === "target_missing") return { ok: false, message: DATABASE_GONE };
    if (error.message === "target_inside") return { ok: false, message: "Ta baza leży w przenoszonym wierszu. Wybierz inną." };
    if (error.message === "options_limit") return { ok: false, message: TOO_MANY_OPTIONS };
    return limitResult(error) ?? { ok: false, message: MOVE_FAILED };
  }
  const missing = missingColumnsSchema.safeParse((data as { missing?: unknown } | null)?.missing);
  if (missing.success) return { ok: false, message: "", missing: missing.data };
  if (typeof (data as { moved?: unknown } | null)?.moved !== "number") return { ok: false, message: MOVE_FAILED };
  refreshApp();
  return { ok: true };
}

// The database returns to the end of the document it was in (reading the page adds it)
export async function restoreDatabase(id: string): Promise<{ ok: true } | Failure> {
  const { supabase, user } = await signedIn();
  if (!idSchema.safeParse(id).success) return NOT_SAVED;
  const { error } = await supabase.from("page_blocks").update({ deleted_at: null }).eq("id", id).eq("user_id", user.id);
  if (error?.message === "parent_in_trash") return { ok: false, message: `Najpierw przywróć wiersz „${error.details || "Bez nazwy"}”.` };
  if (error) return limitResult(error) ?? NOT_SAVED;
  refreshApp();
  return { ok: true };
}

export async function deleteDatabaseForever(id: string): Promise<{ ok: true } | Failure> {
  const { supabase, user } = await signedIn();
  if (!idSchema.safeParse(id).success) return NOT_SAVED;
  const { error } = await supabase.from("page_blocks").delete().eq("id", id).eq("user_id", user.id).not("deleted_at", "is", null);
  if (error) return NOT_SAVED;
  refreshApp();
  return { ok: true };
}
