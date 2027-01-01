// Saves of books, genres, courses and terms: the change shows at once and the save runs in the background
import { toast } from "sonner";

import { formatDatePl } from "@/components/controls/calendar-math";
import { plPlural } from "@/features/sport/model";
import type { ActionResult } from "@/lib/action-result";
import { afterSaves, save, savedToast, useSaves } from "@/lib/saves";
import { formatClockTime } from "@/lib/time/timezones";
import type { Json } from "@/types/database";
import {
  addBook,
  deleteBook,
  deleteGenre,
  finishBook,
  patchBook,
  restoreBook,
  restoreGenre,
  saveGenre,
  setBookGoal,
  undoBook,
  updateBook,
  type BookInput,
  type BookUndo,
} from "./book-actions";
import {
  changeCourse,
  completeNext,
  deleteTerm,
  dropLessonTime,
  restoreTerm,
  saveTerm,
  setLearnGoal,
  setTermDone,
  undoCourse,
  undoTerm,
  type CourseResult,
} from "./course-actions";
import { courseAfter, lessonName, putCourse, type CourseChange } from "./course-model";
import {
  BOOK_STATUS,
  changeBook,
  changeGenre,
  changeTerm,
  COURSE_STATUS,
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
// `onSaved` runs only for the newest.
const newest = new Map<string, symbol>();
function saveNewest<R extends ActionResult>(key: string, field: string, change: Change, send: () => Promise<R>, onSaved?: () => void) {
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
    onSaved: () => isNewest() && onSaved?.(),
  });
}

export const saveBookGoal = (n: number) => void saveNewest("book-goal", "", (d) => ({ ...d, bookGoal: n }), () => setBookGoal(n));
export const saveLearnGoal = (n: number) => void saveNewest("learn-goal", "", (d) => ({ ...d, goalHours: n }), () => setLearnGoal(n));

// ---- Books ----

// The genre may have been added a moment ago and still be on its way
const withGenre = <R extends ActionResult>(genreId: string | null, send: () => Promise<R>) => (genreId === null ? send() : afterSaves(genreId, send));

const undoOfBook = (undo: BookUndo | undefined) =>
  undo && (() => save({ scope, key: undo.id, change: changeBook(undo.id, undo), send: () => undoBook(undo) }));

const saveBookFields = (book: Book, input: BookInput, send: () => Promise<ActionResult & { undo?: BookUndo }>, text?: string) =>
  save({
    scope,
    key: book.id,
    change: changeBook(book.id, savedBook(input, book)),
    send: () => withGenre(input.genreId, send),
    onSaved: ({ undo }) => text !== undefined && savedToast(text, undoOfBook(undo)),
  });

// Returns the id, known before the save
export function saveNewBook(input: BookInput): string {
  const id = crypto.randomUUID();
  void save({
    scope,
    key: id,
    creates: true,
    change: putBook({ id, ...savedBook(input, null), createdAt: new Date().toISOString() }),
    send: () => withGenre(input.genreId, () => addBook(input, id)),
    onSaved: () =>
      savedToast(`Dodano „${input.title}” · ${BOOK_STATUS[input.status].label}`, () => save({ scope, key: id, change: removeBook(id), send: () => deleteBook(id) })),
  });
  return id;
}

export const saveBook = (book: Book, input: BookInput) => void saveBookFields(book, input, () => updateBook(book.id, input), `Zapisano „${input.title}”`);

export const saveFinishedBook = (book: Book, i: Parameters<typeof finishBook>[1], text: string) =>
  void saveBookFields(book, { ...book, status: "read", ...i }, () => finishBook(book.id, i), text);

export const saveBookGenre = (book: Book, genreId: string | null) => void saveBookFields(book, { ...book, genreId }, () => patchBook(book.id, { genreId }));

export const moveBook = (book: Book, status: Book["status"]) =>
  void once(`${book.id}|${status}`, () =>
    saveBookFields(book, { ...book, status }, () => patchBook(book.id, { status }), `„${book.title}” → ${BOOK_STATUS[status].label}`),
  );

export const trashBook = (book: Book) =>
  void once(`${book.id}|trash`, () =>
    save({
      scope,
      key: book.id,
      change: removeBook(book.id),
      send: () => deleteBook(book.id),
      onSaved: () => savedToast(`Usunięto „${book.title}”`, () => save({ scope, key: book.id, change: putBook(book), send: () => restoreBook(book.id) })),
    }),
  );

export function saveBookPage(book: Book, page: number) {
  const target = Math.max(0, Math.min(book.pages ?? 0, page));
  if (target !== book.page) void saveNewest(book.id, "page", changeBook(book.id, { page: target }), () => patchBook(book.id, { page: target }));
}

// "Cofnij" of a series of quick ratings returns to before the first one
const beforeRating = new Map<string, BookUndo>();
export async function saveBookRating({ id, title }: Book, rating: number) {
  const saved = await saveNewest(
    id,
    "rating",
    changeBook(id, { rating }),
    async () => {
      const result = await patchBook(id, { rating });
      if ("undo" in result && result.undo && !beforeRating.has(id)) beforeRating.set(id, result.undo);
      return result;
    },
    () => {
      savedToast(`„${title}”: ${rating} z 5`, undoOfBook(beforeRating.get(id)));
      beforeRating.delete(id);
    },
  );
  if (!saved) beforeRating.delete(id);
}

// ---- Genres ----

type GenreFields = Pick<Genre, "name" | "color">;

// Returns the id, known before the save. Without `text` there is no toast.
export function saveNewGenre({ name, color }: GenreFields, text?: string): string {
  const id = crypto.randomUUID();
  void save({
    scope,
    key: id,
    creates: true,
    change: putGenre({ id, name, color }, Infinity),
    send: () => saveGenre({ id: null, name, color }, id),
    onSaved: () => text !== undefined && savedToast(text, () => save({ scope, key: id, change: removeGenre(id), send: () => deleteGenre(id) })),
  });
  return id;
}

export function saveGenreChange(before: Genre, { name, color }: GenreFields) {
  const { id } = before;
  void save({
    scope,
    key: id,
    change: changeGenre({ id, name, color }),
    send: () => saveGenre({ id, name, color }),
    onSaved: ({ before: stored = before }) =>
      savedToast(`Zapisano gatunek „${name}”`, () => save({ scope, key: id, change: changeGenre(stored), send: () => saveGenre(stored) })),
  });
}

export function removeGenreSave(d: LearnData, genre: Genre) {
  const { id, name } = genre;
  const index = d.genres.findIndex((g) => g.id === id);
  const bookIds = d.books.filter((b) => b.genreId === id).map((b) => b.id);
  const without = bookIds.length > 0 ? ` · ${plPlural(bookIds.length, "książka", "książki", "książek")} bez gatunku` : "";
  void once(id, () =>
    save({
      scope,
      key: id,
      change: removeGenre(id),
      send: () => deleteGenre(id),
      onSaved: () => savedToast(`Usunięto gatunek „${name}”${without}`, () => save({ scope, key: id, change: putGenre(genre, index, bookIds), send: () => restoreGenre(id) })),
    }),
  );
}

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
  // "Cofnij" returns to an earlier version, which is the latest one again
  nextVersion.delete(`${id} ${version}`);
  nextVersion.set(`${id} ${last}`, version);
}

function courseText(c: Course, ch: CourseChange, d: LearnData, result: CourseResult): string {
  const updated = courseAfter(c, ch, d);
  if (!updated) return `Usunięto kurs „${c.title}”${c.status === "active" && c.nextBlock ? " i przyszłe bloki" : ""}`;
  const count = updated.done - c.done;
  // Only a jump of several lessons mentions the time
  const today = result.grew === undefined || count <= 1 ? "" : ` · +${hmLong(result.grew)} dziś`;
  if (updated.status === "fin" && c.status !== "fin")
    return `Ukończono kurs „${c.title}” — certyfikat dodany${c.nextBlock ? ", przyszłe bloki usunięte" : ""}${today}`;
  if (ch.kind === "status") return `„${c.title}” → ${COURSE_STATUS[updated.status]}`;
  if (count > 1) return `Ukończono ${plPlural(count, "lekcję", "lekcje", "lekcji")}${today}`;
  return count === 1 ? `Ukończono: ${lessonName(c, c.done)}` : `Cofnięto postęp w „${c.title}”`;
}

// The last change of a course being saved
const lastChange = new Map<string, string>();

// `d` = the data on the screen. `text` is for changes that courseText does not know: the lesson list, the course details,
// the block times. The promise tells whether the first try worked.
export async function saveCourse(d: LearnData, { id }: Course, change: CourseChange, text?: string, isNext = false): Promise<boolean> {
  const index = d.courses.findIndex((x) => x.id === id);
  const c = d.courses[index];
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
    change: (data: LearnData) => ({ ...data, courses: data.courses.flatMap((x) => (x.id === id ? (courseAfter(x, ch, d) ?? []) : [x])) }),
    send: async () => {
      const result = isNext && ch.kind === "progress" ? await completeNext(id, ch.to) : await changeCourse(id, ch, latestVersion(id, seen));
      if (result.ok) rememberVersion(id, seen, result.updatedAt);
      return result;
    },
    onSaved: (result: CourseResult) => {
      const { undo, logIds } = result;
      // Nothing to change: the database already was like this
      if (undo === undefined) return;
      const undoChange = () =>
        save({
          scope,
          key: id,
          creates: true,
          change: putCourse(c, index),
          send: async () => {
            const undone = await undoCourse(undo);
            if (undone.ok) rememberVersion(id, seen, undone.updatedAt);
            return undone;
          },
        });
      const message = text ?? courseText(c, ch, d, result);
      if (ch.kind !== "progress" || ch.to - c.done <= 1 || !logIds) return savedToast(message, undoChange);
      toast(message, {
        action: {
          label: "Nie licz czasu",
          // The minutes come from the server
          onClick: () =>
            void save({ scope, key: id, change: (data: LearnData) => data, send: () => dropLessonTime(logIds), onSaved: () => savedToast("Czas tych lekcji nie jest liczony", undoChange) }),
        },
        cancel: { label: "Cofnij", onClick: () => void undoChange() },
      });
    },
  });
  if (lastChange.get(id) === content) lastChange.delete(id);
  return saved;
}

// A new course already has its id from the server, so its "Cofnij" is an ordinary save
export const undoNewCourse = (id: string, undo: Json) =>
  save({ scope, key: id, change: (d: LearnData) => ({ ...d, courses: d.courses.filter((c) => c.id !== id) }), send: () => undoCourse(undo) });

// ---- Terms ----

export type TermFields = Pick<Term, "name" | "date" | "startMin">;

const termText = (t: TermFields, clock: LearnData["clock"]) =>
  `„${t.name}” · ${formatDatePl(t.date).slice(0, 5)}${t.startMin === null ? "" : `, ${formatClockTime(Math.floor(t.startMin / 60), t.startMin % 60, clock)}`}`;

// `previous` null = new
export function saveTermFields(clock: LearnData["clock"], courseId: string, previous: Term | null, t: TermFields) {
  if (!previous) {
    const term: Term = { id: crypto.randomUUID(), courseId, ...t, done: false };
    const { id } = term;
    return void save({
      scope,
      key: id,
      creates: true,
      change: putTerm(term),
      send: () => saveTerm({ id: null, courseId, ...t }, id),
      onSaved: () => savedToast(`Dodano termin ${termText(t, clock)}`, () => save({ scope, key: id, change: removeTerm(term), send: () => deleteTerm(id) })),
    });
  }
  if (previous.name === t.name && previous.date === t.date && previous.startMin === t.startMin) return;
  const { id } = previous;
  void save({
    scope,
    key: id,
    change: changeTerm(previous, t),
    send: () => saveTerm({ id, courseId, ...t }),
    onSaved: ({ before = previous }) =>
      savedToast(`Zapisano termin ${termText(t, clock)}`, () =>
        save({ scope, key: id, change: changeTerm(before, { name: before.name, date: before.date, startMin: before.startMin }), send: () => undoTerm(before) }),
      ),
  });
}

export function saveTermDone(t: Term, done: boolean) {
  const set = (value: boolean, onSaved?: () => void) => save({ scope, key: t.id, change: changeTerm(t, { done: value }), send: () => setTermDone(t.id, value), onSaved });
  void set(done, () => savedToast(`${done ? "Odhaczono" : "Cofnięto"} „${t.name}”`, () => set(!done)));
}

export const trashTerm = (t: Term) =>
  void save({
    scope,
    key: t.id,
    change: removeTerm(t),
    send: () => deleteTerm(t.id),
    onSaved: () => savedToast(`Usunięto termin „${t.name}”`, () => save({ scope, key: t.id, change: putTerm(t), send: () => restoreTerm(t.id) })),
  });
