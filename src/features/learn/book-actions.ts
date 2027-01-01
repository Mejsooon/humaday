"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";

import { todayIso, type IsoDate } from "@/components/controls/calendar-math";
import { limitResult } from "@/features/plan/limits";
import { SAVE_ERROR } from "@/features/pages/messages";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { safeTimezone } from "@/lib/time/timezones";
import type { Database } from "@/types/database";
import { savedBook, type Book, type BookFields, type Genre } from "./model";
import { ownRow } from "./own-row";
import {
  bookGoalSchema,
  bookInputSchema,
  bookUndoSchema,
  finishInputSchema,
  genreInputSchema,
  idSchema,
  MAX_AUTHOR,
  MAX_TITLE,
  BAD_DATE,
} from "./schemas";

const BOOK_NOT_FOUND = "Nie znaleziono książki.";
const GENRE_NOT_FOUND = "Nie znaleziono gatunku.";
const GENRE_TAKEN = "Taki gatunek już jest.";
const BAD_PAGES = "Podaj liczbę stron od 1 do 4999.";

export type BookInput = BookFields;
// Everything a book save changes; "Cofnij" writes these fields back
export type BookUndo = Pick<Book, "id" | "title" | "author" | "status" | "pages" | "page" | "pct" | "genreId" | "rating" | "finishedOn" | "note">;

const COLUMNS = "id, title, author, status, pages, page, progress_pct, genre_id, rating, finished_on, note";

async function authenticate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// null on a read error: the action then fails instead of counting in the server time zone
async function todayFor(supabase: SupabaseClient<Database>, userId: string): Promise<IsoDate | null> {
  const { data, error } = await supabase.from("profiles").select("timezone").eq("user_id", userId).maybeSingle();
  return error ? null : todayIso(safeTimezone(data?.timezone));
}

type BookRow = Database["public"]["Tables"]["learn_books"]["Row"];
type StoredBook = Pick<BookRow, "id" | "title" | "author" | "status" | "pages" | "page" | "progress_pct" | "genre_id" | "rating" | "finished_on" | "note">;

async function loadBook(
  supabase: SupabaseClient<Database>,
  userId: string,
  id: string,
): Promise<{ ok: true; state: StoredBook } | { ok: false; message: string }> {
  if (!idSchema.safeParse(id).success) return { ok: false, message: BOOK_NOT_FOUND };
  const { data, error } = await supabase.from("learn_books").select(COLUMNS).eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) return { ok: false, message: SAVE_ERROR };
  if (!data) return { ok: false, message: BOOK_NOT_FOUND };
  return { ok: true, state: data };
}

const toUndo = (s: StoredBook): BookUndo => ({
  id: s.id, title: s.title, author: s.author, status: s.status as Book["status"], pages: s.pages, page: s.page, pct: s.progress_pct,
  genreId: s.genre_id, rating: s.rating, finishedOn: s.finished_on as IsoDate | null, note: s.note,
});
const toInput = (s: StoredBook): BookInput => ({
  title: s.title, author: s.author, status: s.status as Book["status"], pages: s.pages, page: s.page, genreId: s.genre_id,
  rating: s.rating, finishedOn: s.finished_on as IsoDate | null, note: s.note,
});

// `stored` (when editing) lets the values taken from the old table stay: a long title and author, no number of pages, a
// progress percentage, a deleted genre
async function checkBook(supabase: SupabaseClient<Database>, userId: string, input: BookInput, stored: StoredBook | null) {
  const parsed = bookInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const book = parsed.data;
  const saved = savedBook(book, stored && { author: stored.author, pct: stored.progress_pct });
  const { author } = saved;
  if (book.title.length > MAX_TITLE && book.title !== stored?.title) return { ok: false as const, message: `Tytuł może mieć maksymalnie ${MAX_TITLE} znaków.` };
  if (author.length > MAX_AUTHOR && author !== stored?.author) return { ok: false as const, message: `Autor może mieć maksymalnie ${MAX_AUTHOR} znaków.` };
  if (book.pages === null ? stored?.pages !== null : book.pages > 4999 && book.pages !== stored?.pages) return { ok: false as const, message: BAD_PAGES };
  // An imported read book may stay without a date, otherwise it could not be rated
  if (book.status === "read" && book.finishedOn === null && !(stored?.status === "read" && stored.finished_on === null)) return { ok: false as const, message: "Podaj datę skończenia." };
  // Without a number of pages the page stays as it was (imported books have 0)
  if (book.pages === null && book.page > 0 && book.page !== stored?.page) return { ok: false as const, message: "Najpierw podaj liczbę stron." };

  const genreChanged = book.genreId !== null && book.genreId !== stored?.genre_id;
  const [today, genre] = await Promise.all([
    todayFor(supabase, userId),
    genreChanged
      ? supabase.from("learn_genres").select("id").eq("id", book.genreId!).eq("user_id", userId).is("deleted_at", null).maybeSingle()
      : null,
  ]);
  if (today === null || genre?.error) return { ok: false as const, message: SAVE_ERROR };
  // The saved date may stay as it was, also before 2000 or in the future (imported books)
  if (book.finishedOn !== null && book.finishedOn !== stored?.finished_on && (book.finishedOn > today || book.finishedOn < "2000-01-01")) return { ok: false as const, message: BAD_DATE };
  if (genre && !genre.data) return { ok: false as const, message: "Wybierz gatunek z listy." };

  return {
    ok: true as const,
    columns: {
      title: saved.title, author, status: saved.status, pages: saved.pages, page: saved.page, progress_pct: saved.pct, genre_id: saved.genreId,
      rating: saved.rating, finished_on: saved.finishedOn, note: saved.note,
    },
  };
}

// `newId` comes from the screen, which shows the book before the save; a repeated try has the same one
export async function addBook(input: BookInput, newId?: string): Promise<ActionResult & { id?: string }> {
  const { supabase, userId } = await authenticate();
  if (newId !== undefined && !idSchema.safeParse(newId).success) return { ok: false, message: SAVE_ERROR };
  const checked = await checkBook(supabase, userId, input, null);
  if (!checked.ok) return checked;
  const { data, error } = await supabase.from("learn_books").insert({ ...(newId && { id: newId }), user_id: userId, ...checked.columns }).select("id").single();
  if (error && newId) {
    // The first try did save it and only its answer was lost. On any error: the plan limit is checked before the id.
    const earlier = await ownRow(supabase, "learn_books", userId, newId);
    if (earlier === "error") return { ok: false, message: SAVE_ERROR };
    if (earlier) {
      refreshApp();
      return { ok: true, id: newId };
    }
  }
  if (error || !data) return limitResult(error) ?? { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true, id: data.id };
}

async function persistBook(
  id: string,
  patch: (state: StoredBook) => BookInput | { message: string },
): Promise<ActionResult & { undo?: BookUndo }> {
  const { supabase, userId } = await authenticate();
  const stored = await loadBook(supabase, userId, id);
  if (!stored.ok) return stored;
  const input = patch(stored.state);
  if ("message" in input) return { ok: false, message: input.message };
  const checked = await checkBook(supabase, userId, input, stored.state);
  if (!checked.ok) return checked;
  const { data, error } = await supabase
    .from("learn_books")
    .update(checked.columns)
    .eq("id", id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return limitResult(error) ?? { ok: false, message: SAVE_ERROR };
  if (!data) return { ok: false, message: BOOK_NOT_FOUND };
  refreshApp();
  return { ok: true, undo: toUndo(stored.state) };
}

export async function updateBook(id: string, input: BookInput) {
  return persistBook(id, () => input);
}

// The "Skończone!" dialog does not know the rest of the book, so the data is built from the saved state
export async function patchBook(id: string, p: Partial<Pick<BookInput, "status" | "page" | "rating" | "genreId">>) {
  if (p.status === "read") return { ok: false as const, message: "Książkę kończy się przez „Skończone!”." };
  return persistBook(id, (state) => ({ ...toInput(state), ...p }));
}

export async function finishBook(id: string, i: { rating: number; finishedOn: IsoDate; note: string }) {
  const parsed = finishInputSchema.safeParse(i);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  return persistBook(id, (state) => ({ ...toInput(state), status: "read", ...parsed.data }));
}

export async function undoBook(u: BookUndo): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  const parsed = bookUndoSchema.safeParse(u);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  const book = parsed.data;
  const { data, error } = await supabase
    .from("learn_books")
    .update({
      title: book.title, author: book.author, status: book.status, pages: book.pages, page: book.page, progress_pct: book.pct,
      genre_id: book.genreId, rating: book.rating, finished_on: book.finishedOn, note: book.note,
    })
    .eq("id", book.id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return limitResult(error) ?? { ok: false, message: SAVE_ERROR };
  if (!data) return { ok: false, message: BOOK_NOT_FOUND };
  refreshApp();
  return { ok: true };
}

// Deleting touches only a live row (a repeated one does not renew the 30 days in the trash), restoring only a deleted
// one. A row that is already so is fine: the answer of the first try may have been lost.
async function setDeletion(id: string, deletedAt: string | null): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: BOOK_NOT_FOUND };
  const request = supabase.from("learn_books").update({ deleted_at: deletedAt }).eq("id", id).eq("user_id", userId);
  const { data, error } = await (deletedAt === null ? request.not("deleted_at", "is", null) : request.is("deleted_at", null))
    .select("id")
    .maybeSingle();
  if (error) return limitResult(error) ?? { ok: false, message: SAVE_ERROR };
  if (!data) {
    const row = await ownRow(supabase, "learn_books", userId, id);
    if (row === "error") return { ok: false, message: SAVE_ERROR };
    if (row?.deleted !== (deletedAt !== null)) return { ok: false, message: BOOK_NOT_FOUND };
  }
  refreshApp();
  return { ok: true };
}

export async function deleteBook(id: string): Promise<ActionResult> {
  return setDeletion(id, new Date().toISOString());
}

export async function restoreBook(id: string): Promise<ActionResult> {
  return setDeletion(id, null);
}

// Only from the trash
export async function deleteBookForever(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: BOOK_NOT_FOUND };
  const { data, error } = await supabase
    .from("learn_books")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .not("deleted_at", "is", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, message: SAVE_ERROR };
  if (!data) return { ok: false, message: BOOK_NOT_FOUND };
  refreshApp();
  return { ok: true };
}

// An update only: a settings row means "books imported", so nothing but ensure_learn may create it
export async function setBookGoal(n: number): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  const goal = bookGoalSchema.safeParse(n);
  if (!goal.success) return { ok: false, message: goal.error.issues[0]?.message ?? SAVE_ERROR };
  const { data, error } = await supabase.from("learn_settings").update({ book_goal: goal.data }).eq("user_id", userId).select("user_id").maybeSingle();
  if (error || !data) return { ok: false, message: SAVE_ERROR };
  refreshApp();
  return { ok: true };
}


// "Cofnij" of a change = saveGenre with `before`, of a new genre = deleteGenre. `newId` as in addBook.
export async function saveGenre(
  i: { id: string | null; name: string; color: string },
  newId?: string,
): Promise<ActionResult & { id?: string; before?: Genre }> {
  const { supabase, userId } = await authenticate();
  if (newId !== undefined && !idSchema.safeParse(newId).success) return { ok: false, message: SAVE_ERROR };
  const parsed = genreInputSchema.safeParse(i);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const g = parsed.data;
  // The name is unique in the database, but "bez gatunku" is a screen label, not a row
  if (g.name.toLowerCase() === "bez gatunku") return { ok: false, message: GENRE_TAKEN };

  if (g.id === null) {
    const { data: last, error: positionError } = await supabase.from("learn_genres").select("position").eq("user_id", userId).order("position", { ascending: false }).limit(1).maybeSingle();
    if (positionError) return { ok: false, message: SAVE_ERROR };
    const { data, error } = await supabase
      .from("learn_genres")
      .insert({ ...(newId && { id: newId }), user_id: userId, name: g.name, color: g.color, position: (last?.position ?? -1) + 1 })
      .select("id")
      .single();
    if (error?.code === "23505" && newId) {
      const earlier = await ownRow(supabase, "learn_genres", userId, newId);
      if (earlier === "error") return { ok: false, message: SAVE_ERROR };
      if (earlier) {
        refreshApp();
        return { ok: true, id: newId };
      }
    }
    if (error || !data) return { ok: false, message: error?.code === "23505" ? GENRE_TAKEN : SAVE_ERROR };
    refreshApp();
    return { ok: true, id: data.id };
  }

  const { data: previous, error: readError } = await supabase
    .from("learn_genres")
    .select("id, name, color")
    .eq("id", g.id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (readError) return { ok: false, message: SAVE_ERROR };
  if (!previous) return { ok: false, message: GENRE_NOT_FOUND };
  const { data: saved, error } = await supabase
    .from("learn_genres")
    .update({ name: g.name, color: g.color })
    .eq("id", g.id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, message: error.code === "23505" ? GENRE_TAKEN : SAVE_ERROR };
  if (!saved) return { ok: false, message: GENRE_NOT_FOUND };
  refreshApp();
  return { ok: true, id: g.id, before: { id: previous.id, name: previous.name, color: previous.color } };
}

// Soft: books keep the genre in the database, and the loader and the screen treat a deleted one as missing
async function setGenreDeletion(id: string, deletedAt: string | null): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: GENRE_NOT_FOUND };
  const request = supabase.from("learn_genres").update({ deleted_at: deletedAt }).eq("id", id).eq("user_id", userId);
  const { data, error } = await (deletedAt === null ? request.not("deleted_at", "is", null) : request.is("deleted_at", null))
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, message: error.code === "23505" ? GENRE_TAKEN : SAVE_ERROR };
  if (!data) {
    const row = await ownRow(supabase, "learn_genres", userId, id);
    if (row === "error") return { ok: false, message: SAVE_ERROR };
    if (row?.deleted !== (deletedAt !== null)) return { ok: false, message: GENRE_NOT_FOUND };
  }
  refreshApp();
  return { ok: true };
}

export async function deleteGenre(id: string): Promise<ActionResult> {
  return setGenreDeletion(id, new Date().toISOString());
}

export async function restoreGenre(id: string): Promise<ActionResult> {
  return setGenreDeletion(id, null);
}
