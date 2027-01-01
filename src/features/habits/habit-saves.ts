// Saves of habits, their notes and sleep: the change shows at once and the save runs in the background
import { toast } from "sonner";

import type { IsoDate } from "@/components/controls/calendar-math";
import { saveReason } from "@/features/assistant/memory/reason-field";
import { save, useSaves } from "@/lib/saves";
import {
  addHabitNote,
  createHabit,
  deleteHabit,
  deleteHabitNote,
  discardHabit,
  saveSleepLog,
  setHabitArchived,
  setHabitPinned,
  setHabitReminder,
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

export function saveNewHabit({ input, reason, today, onSaved }: { input: HabitInput; reason: string; today: IsoDate; onSaved?: () => void }) {
  const id = crypto.randomUUID();
  const habit: Habit = { ...newHabit(id, input, today), createdAt: new Date().toISOString() };
  void save({
    scope: HABITS_SCOPE,
    key: id,
    creates: true,
    change: (d: HabitsPageData) => addHabit(d, habit),
    send: async () => {
      const result = await createHabit(input, { id });
      if (result?.ok) await saveReason({ text: input.name, reason, area: "habits", linkKind: "habit", linkId: id, targetOn: null });
      return result;
    },
    onSaved,
  });
}

export function saveHabitEdit(id: string, input: HabitInput, today: IsoDate) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => editedHabit(h, input, today)), send: () => updateHabit(id, input) });
}

export function archiveHabit(id: string, today: IsoDate) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => withArchived(h, true, today)), send: () => setHabitArchived(id, true) });
}

// With a full today list the habit comes back without showing there, and only a toast can say so
export const restoreHabit = (id: string, today: IsoDate, name: string) =>
  save({
    scope: HABITS_SCOPE,
    key: id,
    change: (d: HabitsPageData) =>
      changeHabit(d, id, (h) => (archivedSince(h, today) === null ? h : { ...withArchived(h, false, today), showOnToday: h.showOnToday && d.todayCount < TODAY_LIMIT })),
    send: () => setHabitArchived(id, false, { fitToday: true }),
    onSaved: ({ hiddenFromToday }) => {
      const note = restoredNote(hiddenFromToday);
      if (note) toast(`Przywrócono „${name}”${note}`);
    },
  });

export function pinHabit({ id, pinned = false }: Habit) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => ({ ...h, pinned: !pinned })), send: () => setHabitPinned(id, !pinned) });
}

export function saveReminder({ id }: Habit, remindAt: string, onSaved: () => void) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, (h) => ({ ...h, remindAt })), send: () => setHabitReminder(id, remindAt), onSaved });
}

export function removeHabit(id: string) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, () => null), send: () => deleteHabit(id) });
}

export function removeHabitForever(id: string) {
  void save({ scope: HABITS_SCOPE, key: id, change: onHabit(id, () => null), send: () => discardHabit(id) });
}

// Newest first, as from the server; only the details of this habit have its notes
const withNote = (habitId: string, note: Note) => (d: HabitsPageData | HabitDetailData) => {
  if (!("notes" in d) || d.habits[0]?.id !== habitId || d.notes.some((n) => n.id === note.id)) return d;
  const at = d.notes.findIndex((n) => n.date <= note.date);
  return { ...d, notes: at < 0 ? [...d.notes, note] : d.notes.toSpliced(at, 0, note) };
};
const withoutNote = (id: string) => (d: HabitsPageData | HabitDetailData) => ("notes" in d ? { ...d, notes: d.notes.filter((n) => n.id !== id) } : d);

export function saveNewNote(habitId: string, date: IsoDate, text: string) {
  const note: Note = { id: crypto.randomUUID(), date, text };
  void save({ scope: HABITS_SCOPE, key: note.id, creates: true, change: withNote(habitId, note), send: () => addHabitNote(habitId, date, text, note.id) });
}

export function removeNote({ id }: Note) {
  void save({ scope: HABITS_SCOPE, key: id, change: withoutNote(id), send: () => deleteHabitNote(id) });
}

// `before` and `text` served the undo that is gone; sleep-dialog.tsx still passes them
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function saveSleep(before: SleepLog | null, log: SleepLog, text: string) {
  void save({
    scope: HABITS_SCOPE,
    key: `sleep|${log.date}`,
    change: (d: HabitsPageData) => ({
      ...d,
      sleepLogs: [...d.sleepLogs.filter((l) => l.date !== log.date), log].sort((a, b) => (a.date < b.date ? -1 : 1)),
    }),
    send: () => saveSleepLog(log),
  });
}
