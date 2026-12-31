// What a save does to the habits on the screen before the server answers; the same rules as in actions.ts
import type { IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import type { HabitInput } from "./actions";
import type { HabitsPageData } from "./load-habits";
import { activeVersion, archivedSince, isMinutes, linkOn, scheduleOn, type Habit, type ScheduleVersion } from "./model";

const byDate = (versions: ScheduleVersion[]) => versions.sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1));

const onToday = (habit: Habit | null, today: IsoDate) => Number(!!habit && habit.showOnToday && archivedSince(habit, today) === null);

export function addHabit<D extends HabitsPageData>(d: D, habit: Habit): D {
  if (d.habits.some((h) => h.id === habit.id)) return d;
  return { ...d, habits: [...d.habits, habit], todayCount: d.todayCount + onToday(habit, d.today) };
}

// null = the habit goes away
export function changeHabit<D extends HabitsPageData>(d: D, id: string, change: (habit: Habit) => Habit | null): D {
  const before = d.habits.find((h) => h.id === id);
  if (!before) return d;
  const after = change(before);
  return {
    ...d,
    habits: d.habits.flatMap((h) => (h.id !== id ? [h] : after ? [after] : [])),
    todayCount: d.todayCount - onToday(before, d.today) + onToday(after, d.today),
  };
}

export function editedHabit(habit: Habit, input: HabitInput, today: IsoDate): Habit {
  const { goal, blockId, schedule } = input;
  const isDaily = schedule.type === "weekdays" && schedule.weekdays.length === 7;
  const version: ScheduleVersion = { validFrom: today, type: isDaily ? "daily" : schedule.type, weekdays: isDaily ? [] : schedule.weekdays, timesPerWeek: schedule.timesPerWeek };
  const isSame = (v: ScheduleVersion | null | undefined) =>
    v?.type === version.type && v.timesPerWeek === version.timesPerWeek && [...v.weekdays].sort().join(",") === [...version.weekdays].sort().join(",");
  const current = scheduleOn(habit, today) ?? habit.schedules[0];
  const yesterday = addDays(today, -1);
  let { schedules, links } = habit;
  // The schedule of an archived habit stays, and going back to yesterday's removes the change of today
  if (current?.type !== "paused" && !isSame(current)) {
    const others = schedules.filter((v) => v.validFrom !== today);
    schedules = isSame(scheduleOn(habit, yesterday)) ? others : byDate([...others, version]);
  }
  if (blockId !== undefined && blockId !== (linkOn(habit, today)?.blockId ?? null)) {
    links = links.filter((l) => l.from < today).map((l) => (l.to === null || l.to >= today ? { ...l, to: yesterday } : l));
    if (blockId) links.push({ blockId, from: today, to: null });
  }
  return {
    ...habit,
    name: input.name,
    remindAt: input.remindAt,
    showOnToday: input.showOnToday,
    icon: input.icon ?? habit.icon,
    color: input.color ?? habit.color,
    ...(goal !== undefined && { goalQty: goal?.qty ?? null, goalUnit: goal?.unit ?? null, countsReading: isMinutes(goal?.unit ?? null) && !!input.countsReading }),
    schedules,
    links,
  };
}

export const newHabit = (id: string, input: HabitInput, today: IsoDate): Habit =>
  editedHabit(
    { id, name: "", remindAt: null, showOnToday: false, createdAt: "", schedules: [], countsReading: false, icon: "act", color: "szalwia", links: [], unsaved: true },
    input,
    today,
  );

export function withArchived(habit: Habit, archived: boolean, today: IsoDate): Habit {
  const since = archivedSince(habit, today);
  const previous = activeVersion(habit, today) ?? habit.schedules[0];
  if ((since !== null) === archived || !previous) return habit;
  const yesterday = addDays(today, -1);
  const others = habit.schedules.filter((v) => v.validFrom !== today);
  // Archiving or restoring of the same day is taken back without a trace
  if (archived ? scheduleOn(habit, yesterday)?.type === "paused" : since === today) return { ...habit, schedules: others };
  if (!archived) return { ...habit, schedules: byDate([...others, { ...previous, validFrom: today }]) };
  const paused: ScheduleVersion = { validFrom: today, type: "paused", weekdays: [], timesPerWeek: null };
  // A schedule that starts today moves to yesterday, so that the pause does not replace it
  const past = previous.validFrom >= today ? [...others.filter((v) => v.validFrom !== yesterday), { ...previous, validFrom: yesterday }] : others;
  return { ...habit, schedules: byDate([...past, paused]) };
}
