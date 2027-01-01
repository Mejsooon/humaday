// Saves of habits, their notes and sleep: the change shows at once and the save runs in the background
import type { IsoDate } from "@/components/controls/calendar-math";
import { saveReason, undoBoth } from "@/features/assistant/memory/reason-field";
import { save, savedToast, useSaves } from "@/lib/saves";
import {
  addHabitNote,
  createHabit,
  deleteHabit,
  deleteHabitNote,
  deleteSleepLog,
  discardHabit,
  saveSleepLog,
  setHabitArchived,
  setHabitPinned,
  setHabitReminder,
  undoHabitArchive,
  undoHabitEdit,
  updateHabit,
  type HabitInput,
} from "./actions";
import { addHabit, changeHabit, editedHabit, newHabit, withArchived } from "./habit-changes";
import type { HabitDetailData, HabitsPageData } from "./load-habits";
import { archivedSince, TODAY_LIMIT, type Habit } from "./model";
import type { SleepLog } from "./sleep";
import { restoredNote } from "./text";

export const HABITS_SCOPE = "habits";
type Note = HabitDetailData["notes"][number];

export const useHabitSaves = <D extends HabitsPageData>(server: D): D => useSaves(HABITS_SCOPE, server, server);

const onHabit = (id: string, change: (habit: Habit) => Habit | null) => (d: HabitsPageData) => changeHabit(d, id, change);

export function saveNewHabit({ input, reason, today, text }: { input: HabitInput; reason: string; today: IsoDate; text: string }) {
  const id = crypto.randomUUID();
  const habit: Habit = { ...newHabit(id, input, today), createdAt: new Date().toISOString() };
  let goalId: string | null = null;
  void save({
    scope: HABITS_SCOPE,
    key: id,
    creates: true,
    change: (d: HabitsPageData) => addHabit(d, habit),
    send: async () => {
      const result = await createHabit(input, { id });
      if (result?.ok) goalId = await saveReason({ text: input.name, reason, area: "habits", linkKind: "habit", linkId: id, targetOn: null });
      return result;
    },
    onSaved: () => savedToast(text, () => save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, () => null), send: () => undoBoth(() => discardHabit(id), goalId) })),
  });
}

export function saveHabitEdit(before: Habit, input: HabitInput, today: IsoDate, text: string) {
  const { id } = before;
  void save({
    scope: HABITS_SCOPE,
    key: id,
    change: onHabit(id, (h) => editedHabit(h, input, today)),
    send: () => updateHabit(id, input),
    onSaved: ({ undo }) =>
      savedToast(
        text,
        undo &&
          (() =>
            save({
              scope: HABITS_SCOPE,
              key: id,
              change: onHabit(id, (h) => ({ ...before, pinned: h.pinned, schedules: archivedSince(h, today) ? h.schedules : before.schedules })),
              send: () => undoHabitEdit(id, undo),
            })),
      ),
  });
}

export function archiveHabit(id: string, today: IsoDate, text: string) {
  void save({
    scope: HABITS_SCOPE,
    key: id,
    change: onHabit(id, (h) => withArchived(h, true, today)),
    send: () => setHabitArchived(id, true),
    onSaved: ({ undo }) =>
      savedToast(text, undo && (() => save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => withArchived(h, false, today)), send: () => undoHabitArchive(id, undo) }))),
  });
}

// With a full today list the habit comes back without showing there, and the toast says so instead of `ending`
export const restoreHabit = (id: string, today: IsoDate, text: string, ending = "") =>
  save({
    scope: HABITS_SCOPE,
    key: id,
    change: (d: HabitsPageData) =>
      changeHabit(d, id, (h) => (archivedSince(h, today) === null ? h : { ...withArchived(h, false, today), showOnToday: h.showOnToday && d.todayCount < TODAY_LIMIT })),
    send: () => setHabitArchived(id, false, { fitToday: true }),
    onSaved: ({ undo, hiddenFromToday }) =>
      savedToast(
        `${text}${restoredNote(hiddenFromToday) || ending}`,
        undo && (() => save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => withArchived(h, true, today)), send: () => undoHabitArchive(id, undo) })),
      ),
  });

export function pinHabit({ id, pinned = false }: Habit, text: string, withUndo: boolean) {
  const pin = (value: boolean, onSaved?: () => void) =>
    save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => ({ ...h, pinned: value })), send: () => setHabitPinned(id, value), onSaved });
  void pin(!pinned, () => savedToast(text, withUndo ? () => pin(pinned) : undefined));
}

export function saveReminder({ id, remindAt: before }: Habit, remindAt: string, onSaved: (undo: () => void) => void) {
  const remind = (time: string | null, done?: () => void) =>
    save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => ({ ...h, remindAt: time })), send: () => setHabitReminder(id, time), onSaved: done });
  void remind(remindAt, () => onSaved(() => void remind(before)));
}

export function removeHabit(id: string) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, () => null), send: () => deleteHabit(id) });
}

export function removeHabitForever(id: string, text: string) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, () => null), send: () => discardHabit(id), onSaved: () => savedToast(text) });
}

// Newest first, as from the server; only the details of this habit have its notes
const withNote = (habitId: string, note: Note) => (d: HabitsPageData | HabitDetailData) => {
  if (!("notes" in d) || d.habits[0]?.id !== habitId || d.notes.some((n) => n.id === note.id)) return d;
  const at = d.notes.findIndex((n) => n.date <= note.date);
  return { ...d, notes: at < 0 ? [...d.notes, note] : d.notes.toSpliced(at, 0, note) };
};
const withoutNote = (id: string) => (d: HabitsPageData | HabitDetailData) => ("notes" in d ? { ...d, notes: d.notes.filter((n) => n.id !== id) } : d);

const putNote = (habitId: string, note: Note, onSaved?: () => void) =>
  save({ scope: HABITS_SCOPE, key: note.id, creates: true, change: withNote(habitId, note), send: () => addHabitNote(habitId, note.date, note.text, note.id), onSaved });
const dropNote = ({ id }: Note, onSaved?: () => void) =>
  save({ scope: HABITS_SCOPE, key: id, change: withoutNote(id), send: () => deleteHabitNote(id), onSaved });

export function saveNewNote(habitId: string, date: IsoDate, noteText: string, text: string) {
  const note: Note = { id: crypto.randomUUID(), date, text: noteText };
  void putNote(habitId, note, () => savedToast(text, () => dropNote(note)));
}

export function removeNote(habitId: string, note: Note, text: string) {
  void dropNote(note, () => savedToast(text, () => putNote(habitId, note)));
}

// null = no entry for this night
function putSleep(date: IsoDate, log: SleepLog | null, onSaved?: () => void) {
  return save({
    scope: HABITS_SCOPE,
    key: `sleep|${date}`,
    change: (d: HabitsPageData) => ({
      ...d,
      sleepLogs: [...d.sleepLogs.filter((l) => l.date !== date), ...(log ? [log] : [])].sort((a, b) => (a.date < b.date ? -1 : 1)),
    }),
    send: () => (log ? saveSleepLog(log) : deleteSleepLog(date)),
    onSaved,
  });
}

export function saveSleep(before: SleepLog | null, log: SleepLog, text: string) {
  void putSleep(log.date, log, () => savedToast(text, () => putSleep(log.date, before)));
}
