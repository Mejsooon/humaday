// Saves of books, genres, courses and terms: the change shows at once and the save runs in the background
import { toast } from "sonner";

import { plPlural } from "@/features/sport/model";
import type { ActionResult } from "@/lib/action-result";
import { afterSaves, save, useSaves } from "@/lib/saves";
import {
  addBook,
  deleteBook,
  deleteGenre,
  finishBook,
  patchBook,
  saveGenre,
  setBookGoal,
  updateBook,
  type BookInput,
} from "./book-actions";
import {
  changeCourse,
  completeNext,
  deleteTerm,
  dropLessonTime,
  saveTerm,
  setLearnGoal,
  setTermDone,
  type CourseResult,
} from "./course-actions";
import { courseAfter, type CourseChange } from "./course-model";
import {
  changeBook,
  changeGenre,
  changeTerm,
  hmLong,
  putBook,
  putGenre,
  putTerm,
  removeBook,
  removeGenre,
  removeTerm,
  savedBook,
  type Book,
  type Course,
  type Genre,
  type LearnData,
  type Term,
} from "./model";

const scope = "learn";
type Change = (d: LearnData) => LearnData;

export const useLearnSaves = (server: LearnData) => useSaves(scope, server, server);

// A second click on the same thing (for example in a closing menu) does not save again
const running = new Set<string>();
async function once(key: string, action: () => Promise<boolean>) {
  if (running.has(key)) return;
  running.add(key);
  await action();
  running.delete(key);
}

// Quick clicks on one number: of those waiting for a save only the newest is sent, and the skipped ones no longer show.
const newest = new Map<string, symbol>();
function saveNewest<R extends ActionResult>(key: string, field: string, change: Change, send: () => Promise<R>) {
  const slot = `${key}:${field}`;
  const mine = Symbol();
  newest.set(slot, mine);
  const isNewest = () => newest.get(slot) === mine;
  let skipped = false;
  return save({
    scope,
    key,
    change: (d: LearnData) => (skipped ? d : change(d)),
    send: async (): Promise<ActionResult> => {
      skipped = !isNewest();
      return skipped ? { ok: true } : send();
    },
  });
}

export const saveBookGoal = (n: number) => void saveNewest("book-goal", "", (d) => ({ ...d, bookGoal: n }), () => setBookGoal(n));
export const saveLearnGoal = (n: number) => void saveNewest("learn-goal", "", (d) => ({ ...d, goalHours: n }), () => setLearnGoal(n));

// ---- Books ----

// The genre may have been added a moment ago and still be on its way
const withGenre = <R extends ActionResult>(genreId: string | null, send: () => Promise<R>) => (genreId === null ? send() : afterSaves(genreId, send));

const saveBookFields = (book: Book, input: BookInput, send: () => Promise<ActionResult>) =>
  save({ scope, key: book.id, change: changeBook(book.id, savedBook(input, book)), send: () => withGenre(input.genreId, send) });

// Returns the id, known before the save
export function saveNewBook(input: BookInput): string {
  const id = crypto.randomUUID();
  void save({
    scope,
    key: id,
    creates: true,
    change: putBook({ id, ...savedBook(input, null), createdAt: new Date().toISOString() }),
    send: () => withGenre(input.genreId, () => addBook(input, id)),
  });
  return id;
}

export const saveBook = (book: Book, input: BookInput) => void saveBookFields(book, input, () => updateBook(book.id, input));

export const saveFinishedBook = (book: Book, i: Parameters<typeof finishBook>[1]) =>
  void saveBookFields(book, { ...book, status: "read", ...i }, () => finishBook(book.id, i));

export const saveBookGenre = (book: Book, genreId: string | null) => void saveBookFields(book, { ...book, genreId }, () => patchBook(book.id, { genreId }));

export const moveBook = (book: Book, status: Book["status"]) =>
  void once(`${book.id}|${status}`, () => saveBookFields(book, { ...book, status }, () => patchBook(book.id, { status })));

export const trashBook = (book: Book) =>
  void once(`${book.id}|trash`, () => save({ scope, key: book.id, deletes: true, change: removeBook(book.id), send: () => deleteBook(book.id) }));

export function saveBookPage(book: Book, page: number) {
  const target = Math.max(0, Math.min(book.pages ?? 0, page));
  if (target !== book.page) void saveNewest(book.id, "page", changeBook(book.id, { page: target }), () => patchBook(book.id, { page: target }));
}

export const saveBookRating = ({ id }: Book, rating: number) => void saveNewest(id, "rating", changeBook(id, { rating }), () => patchBook(id, { rating }));

// ---- Genres ----

type GenreFields = Pick<Genre, "name" | "color">;

// Returns the id, known before the save
export function saveNewGenre({ name, color }: GenreFields): string {
  const id = crypto.randomUUID();
  void save({
    scope,
    key: id,
    creates: true,
    change: putGenre({ id, name, color }),
    send: () => saveGenre({ id: null, name, color }, id),
  });
  return id;
}

export const saveGenreChange = (genre: Genre) => void save({ scope, key: genre.id, change: changeGenre(genre), send: () => saveGenre(genre) });

export const removeGenreSave = (id: string) => void once(id, () => save({ scope, key: id, deletes: true, change: removeGenre(id), send: () => deleteGenre(id) }));

// ---- Courses ----

// A course version the screen has seen → the one after our own save. The server refuses a change counted on an older
// version, and the next change is often made before the screen gets the new one.
// Exported for the tests, which use the same courses again
export const nextVersion = new Map<string, string>();
function latestVersion(id: string, seen: string): string {
  let version = seen;
  for (let next; (next = nextVersion.get(`${id} ${version}`)) !== undefined; ) version = next;
  return version;
}
function rememberVersion(id: string, seen: string, version: string | undefined) {
  const last = latestVersion(id, seen);
  if (version === undefined || version === last) return;
  nextVersion.set(`${id} ${last}`, version);
}

// A finished course leaves the open tab and gets a certificate; the time of several lessons at once is counted on its own
function courseText(c: Course, updated: Course, grew: number | undefined): string | null {
  const count = updated.done - c.done;
  const today = grew === undefined || count <= 1 ? "" : ` · +${hmLong(grew)} dziś`;
  if (updated.status === "fin" && c.status !== "fin")
    return `Ukończono kurs „${c.title}”, certyfikat dodany${c.nextBlock ? ", przyszłe bloki usunięte" : ""}${today}`;
  return count > 1 && today ? `Ukończono ${plPlural(count, "lekcję", "lekcje", "lekcji")}${today}` : null;
}

// The last change of a course being saved
const lastChange = new Map<string, string>();

// `d` = the data on the screen. `text` says what the screen does not show. The promise tells whether the first try worked.
export async function saveCourse(d: LearnData, { id }: Course, change: CourseChange, text?: string, isNext = false): Promise<boolean> {
  const c = d.courses.find((x) => x.id === id);
  if (!c) return false;
  const ch = change.kind === "removeLesson" ? { ...change, left: c.lessons.filter((_, i) => i !== change.index) } : change;
  const content = JSON.stringify(ch);
  // A second click on the same thing, for example in a closing menu
  if (lastChange.get(id) === content) return true;
  lastChange.set(id, content);
  const seen = c.updatedAt;

  const saved = await save({
    scope,
    key: id,
    // The later changes were counted on this one
    creates: true,
    deletes: ch.kind === "delete" || ch.kind === "removeLesson",
    change: (data: LearnData) => ({ ...data, courses: data.courses.flatMap((x) => (x.id === id ? (courseAfter(x, ch, d) ?? []) : [x])) }),
    send: async () => {
      const result = isNext && ch.kind === "progress" ? await completeNext(id, ch.to) : await changeCourse(id, ch, latestVersion(id, seen));
      if (result.ok) rememberVersion(id, seen, result.updatedAt);
      return result;
    },
    onSaved: (result: CourseResult) => {
      // Nothing to change: the database already was like this
      if (result.undo === undefined) return;
      const updated = courseAfter(c, ch, d);
      const message = text ?? (updated && courseText(c, updated, result.grew));
      if (!message) return;
      const { logIds } = result;
      if (ch.kind !== "progress" || ch.to - c.done <= 1 || !logIds) return void toast(message);
      toast(message, {
        action: {
          label: "Nie licz czasu",
          // The minutes come from the server
          onClick: () => void save({ scope, key: id, change: (data: LearnData) => data, send: () => dropLessonTime(logIds) }),
        },
      });
    },
  });
  if (lastChange.get(id) === content) lastChange.delete(id);
  return saved;
}

// ---- Terms ----

export type TermFields = Pick<Term, "name" | "date" | "startMin">;

// `previous` null = new
export function saveTermFields(courseId: string, previous: Term | null, t: TermFields, onSaved?: () => void) {
  if (!previous) {
    const term: Term = { id: crypto.randomUUID(), courseId, ...t, done: false };
    const { id } = term;
    return void save({ scope, key: id, creates: true, change: putTerm(term), send: () => saveTerm({ id: null, courseId, ...t }, id), onSaved });
  }
  if (previous.name === t.name && previous.date === t.date && previous.startMin === t.startMin) return;
  const { id } = previous;
  void save({ scope, key: id, change: changeTerm(previous, t), send: () => saveTerm({ id, courseId, ...t }) });
}

export const saveTermDone = (t: Term, done: boolean) => void save({ scope, key: t.id, change: changeTerm(t, { done }), send: () => setTermDone(t.id, done) });

export const trashTerm = (t: Term) => void save({ scope, key: t.id, deletes: true, change: removeTerm(t), send: () => deleteTerm(t.id) });
