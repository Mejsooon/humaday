"use client";

// Saves of exercises: the change shows at once on the list and on the page of the exercise, and the save runs in the
// background
import { realId, save, useSaves } from "@/lib/saves";
import { setExerciseBodyweight } from "./actions";
import { deleteExercise, saveExercise, setExerciseHidden, type ExerciseInput } from "./exercise-actions";
import type { CatalogItem } from "./library";
import { isBodyweightKind, type ExerciseRow } from "./model";

const SCOPE = "exercises";
type Data = { exercises: ExerciseRow[] } | { exercise: ExerciseRow };

export const useExerciseSaves = <D extends Data>(server: D): D => useSaves(SCOPE, server, server);

export const exerciseInput = (c: CatalogItem): ExerciseInput => ({
  ...(c.id && { id: c.id }),
  name: c.name,
  group: c.group as ExerciseInput["group"],
  equipment: c.equipment as ExerciseInput["equipment"],
  kind: c.kind,
  restS: c.restS,
  note: c.note,
});

// A built-in exercise gets its row, and with it an id, at the first change
const keyOf = (c: CatalogItem) => c.id || c.name.toLowerCase();
const knownId = (c: CatalogItem) => {
  const id = realId(keyOf(c));
  return id === c.name.toLowerCase() ? null : id;
};

const rowOf = (c: CatalogItem): ExerciseRow => ({
  id: knownId(c) ?? "",
  name: c.name,
  kind: c.kind,
  bodyweight: isBodyweightKind(c.kind),
  muscle_group: c.group,
  equipment: c.equipment || null,
  hidden: c.hidden,
  rest_s: c.restS,
  note: c.note || null,
  created_at: null,
  user_id: "",
});

// `row` null = the exercise disappears; one that the list does not have yet is added
const put = (c: CatalogItem, row: ExerciseRow | null) => (d: Data): Data => {
  const id = knownId(c);
  const same = (e: ExerciseRow) => (id !== null && e.id === id) || e.name.toLowerCase() === c.name.toLowerCase();
  if ("exercise" in d) return row && same(d.exercise) ? { ...d, exercise: { ...row, id: d.exercise.id } } : d;
  const at = d.exercises.findIndex(same);
  if (row === null) return at < 0 ? d : { ...d, exercises: d.exercises.toSpliced(at, 1) };
  return { ...d, exercises: at < 0 ? [...d.exercises, row] : d.exercises.with(at, { ...row, id: d.exercises[at].id || row.id }) };
};

export function addExercise(item: CatalogItem, onSaved?: () => void) {
  const id = crypto.randomUUID();
  const added = { ...item, id };
  void save<Data, Awaited<ReturnType<typeof saveExercise>>>({
    scope: SCOPE,
    key: id,
    // A built-in one may have a row already, and then the answer has its id
    splitId: id,
    creates: true,
    change: put(added, rowOf(added)),
    send: () => saveExercise(exerciseInput({ ...item, id: null }), id),
    onSaved,
  });
}

export function changeExercise(item: CatalogItem, previous: CatalogItem) {
  const key = keyOf(previous);
  void save<Data, Awaited<ReturnType<typeof saveExercise>>>({
    scope: SCOPE,
    key,
    splitId: previous.id ? undefined : key,
    change: put(previous, rowOf({ ...item, id: previous.id })),
    send: () => saveExercise(exerciseInput({ ...item, id: knownId(previous) })),
  });
}

export function removeExercise(c: CatalogItem) {
  void save({ scope: SCOPE, key: keyOf(c), deletes: true, change: put(c, null), send: deleteExercise });
}

export function hideExercise(c: CatalogItem, hidden: boolean) {
  void save<Data, Awaited<ReturnType<typeof setExerciseHidden>>>({
    scope: SCOPE,
    key: keyOf(c),
    splitId: c.id ? undefined : keyOf(c),
    change: put(c, rowOf({ ...c, hidden })),
    send: () => {
      const id = knownId(c);
      return setExerciseHidden(id ? { id } : { name: c.name }, hidden);
    },
  });
}

export function changeBodyweight(exercise: ExerciseRow, bodyweight: boolean) {
  void save<Data, Awaited<ReturnType<typeof setExerciseBodyweight>>>({
    scope: SCOPE,
    key: exercise.id,
    change: (d) =>
      "exercise" in d && d.exercise.id === exercise.id ? { ...d, exercise: { ...d.exercise, bodyweight, kind: bodyweight ? "wbw" : "wr" } } : d,
    send: (id) => setExerciseBodyweight(id, bodyweight),
  });
}
