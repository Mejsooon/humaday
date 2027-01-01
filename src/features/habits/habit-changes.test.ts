import { describe, expect, it } from "vitest";

import type { HabitInput } from "./actions";
import { addHabit, changeHabit, editedHabit, newHabit, withArchived } from "./habit-changes";
import type { HabitsPageData } from "./load-habits";
import type { Habit, ScheduleVersion } from "./model";

const TODAY = "2026-11-17";
const version = (validFrom: string, type: ScheduleVersion["type"] = "daily", weekdays: number[] = []): ScheduleVersion => ({ validFrom, type, weekdays, timesPerWeek: null });
const input = (changes: Partial<HabitInput> = {}): HabitInput => ({
  name: "Woda",
  schedule: { type: "daily", weekdays: [], timesPerWeek: null },
  remindAt: null,
  showOnToday: true,
  ...changes,
});
const habit = (changes: Partial<Habit> = {}): Habit => ({ ...newHabit("h1", input(), "2026-10-01"), ...changes });
const days = (weekdays: number[]) => ({ schedule: { type: "weekdays" as const, weekdays, timesPerWeek: null } });

describe("editedHabit", () => {
  it("a new schedule starts today, and going back to yesterday's removes it", () => {
    const changed = editedHabit(habit(), input(days([1, 3])), TODAY);
    expect(changed.schedules).toEqual([version("2026-10-01"), version(TODAY, "weekdays", [1, 3])]);
    expect(editedHabit(changed, input(days([2])), TODAY).schedules).toEqual([version("2026-10-01"), version(TODAY, "weekdays", [2])]);
    expect(editedHabit(changed, input(days([1, 2, 3, 4, 5, 6, 7])), TODAY).schedules).toEqual([version("2026-10-01")]);
  });

  it("the schedule of an archived habit stays", () => {
    const archived = withArchived(habit(), true, TODAY);
    expect(editedHabit(archived, input(days([1])), TODAY).schedules).toEqual(archived.schedules);
  });

  it("another block closes the old link yesterday, an omitted one leaves the links alone", () => {
    const linked = habit({ links: [{ blockId: "a", from: "2026-11-01", to: null }] });
    expect(editedHabit(linked, input({ blockId: "b" }), TODAY).links).toEqual([
      { blockId: "a", from: "2026-11-01", to: "2026-11-16" },
      { blockId: "b", from: TODAY, to: null },
    ]);
    expect(editedHabit(linked, input(), TODAY).links).toEqual(linked.links);
  });

  it("an omitted goal stays, null clears it together with the reading", () => {
    const reading = habit({ goalQty: 20, goalUnit: "min", countsReading: true });
    expect(editedHabit(reading, input(), TODAY)).toMatchObject({ goalQty: 20, countsReading: true });
    expect(editedHabit(reading, input({ goal: null, countsReading: true }), TODAY)).toMatchObject({ goalQty: null, countsReading: false });
  });
});

describe("withArchived", () => {
  it("archiving and restoring on the same day leaves no trace", () => {
    const archived = withArchived(habit(), true, TODAY);
    expect(archived.schedules).toEqual([version("2026-10-01"), version(TODAY, "paused")]);
    expect(withArchived(archived, false, TODAY)).toEqual(habit());
  });

  it("a schedule that starts today moves to yesterday, and an older pause ends today", () => {
    expect(withArchived(habit({ schedules: [version(TODAY)] }), true, TODAY).schedules).toEqual([version("2026-11-16"), version(TODAY, "paused")]);
    const paused = habit({ schedules: [version("2026-10-01"), version("2026-11-01", "paused")] });
    expect(withArchived(paused, false, TODAY).schedules).toEqual([...paused.schedules, version(TODAY)]);
  });
});

it("the number of habits shown on today follows every change", () => {
  const empty = { today: TODAY, habits: [] as Habit[], todayCount: 3 } as unknown as HabitsPageData;
  const added = addHabit(addHabit(empty, habit()), habit());
  expect(added).toMatchObject({ habits: [{ id: "h1" }], todayCount: 4 });
  expect(changeHabit(added, "h1", (h) => withArchived(h, true, TODAY)).todayCount).toBe(3);
  expect(changeHabit(added, "h1", () => null)).toMatchObject({ habits: [], todayCount: 3 });
  // A habit this screen does not have
  expect(changeHabit(added, "h2", () => null)).toBe(added);
});
