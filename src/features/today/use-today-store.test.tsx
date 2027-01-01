import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastError, setHabitCheck } = vi.hoisted(() => ({ toastError: vi.fn(), setHabitCheck: vi.fn() }));
vi.mock("@/features/habits/actions", () => ({ setHabitCheck, setHabitProgress: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: toastError, dismiss: vi.fn() }) }));

import type { HabitsPageData } from "@/features/habits/load-habits";
import { clearSaves, save } from "@/lib/saves";
import type { TaskRow } from "@/features/tasks/model";
import type { TodayData } from "./load-today";
import { useTodayStore, type TodayChange } from "./use-today-store";

function task(id: string, done: boolean): TaskRow {
  return {
    id,
    user_id: "u1",
    title: id,
    done,
    done_at: null,
    due_date: "2026-11-17",
    block_id: "b1",
    occurrence_date: "2026-11-17",
    position: 0,
    created_at: null,
    project_task_id: null,
  };
}

function todayData(tasks: TaskRow[]): TodayData {
  return {
    trip: null,
    exceptions: [],
    range: { from: "2026-11-01", to: "2026-12-31" },
    meals: [],
    projects: [],
    blockProjects: new Map(),
    templates: [],
    firstSteps: { hidden: true, done: { blok: true, nawyk: true, sen: true, trening: true, push: true } },
    hasStats: true,
    activityKinds: [],
    profile: {
      timezone: "Europe/Warsaw",
      weekStart: "mon",
      clock: "24",
      currency: "zł",
      displayName: null,
      avatarPath: null,
      sleepGoalMin: 480,
      kmGoalOn: false,
      weeklyKmGoal: 25,
      workoutsGoalOn: false,
      weeklyWorkoutsGoal: 3,
      weightKg: null,
      sleepBedtime: "23:00",
      confirmAsk: true,
      eveningSummary: true,
      eveningSummaryMin: 1260,
      autoRoutines: true,
    },
    today: "2026-11-17",
    nowMin: 600,
    weekStartDate: "2026-11-16",
    renewals: null,
    statuses: [],
    statusSince: "2026-01-01",
    blocks: [],
    occurrencesToday: [],
    categories: [],
    tasks,
    habits: [],
    checks: new Map(),
    sleepLogs: [],
    occurrences: [],
    sportItems: [],
  };
}

const check: TodayChange = (d) => ({
  ...d,
  tasks: d.tasks.map((t) => (t.id === "t1" ? { ...t, done: true } : t)),
});

beforeEach(() => vi.clearAllMocks());

describe("useTodayStore", () => {
  it("a change shows at once and stays after success", async () => {
    let finish: (v: { ok: true }) => void = () => {};
    // The same data object: new data on every render would mean a new server state
    const d = todayData([task("t1", false)]);
    const { result } = renderHook(() => useTodayStore(d));
    let promise: Promise<boolean> = Promise.resolve(false);
    act(() => {
      promise = result.current.applyOptimistic(
        check,
        () => new Promise((r) => (finish = r)),
      );
    });
    expect(result.current.data.tasks[0].done).toBe(true);
    await act(async () => {
      finish({ ok: true });
      await promise;
    });
    expect(result.current.data.tasks[0].done).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("an action error reverts the change and shows a toast", async () => {
    const d = todayData([task("t1", false)]);
    const { result } = renderHook(() => useTodayStore(d));
    let saved = true;
    await act(async () => {
      saved = await result.current.applyOptimistic(check, async () => ({
        ok: false,
        message: "x",
      }));
    });
    expect(saved).toBe(false);
    expect(result.current.data.tasks[0].done).toBe(false);
    expect(toastError).toHaveBeenCalledWith(
      "Nie udało się zapisać. Spróbuj ponownie.",
      expect.objectContaining({ action: expect.objectContaining({ label: "Ponów" }) }),
    );
  });

  it("\"Ponów\" after new server data applies the change exactly once and does not lose it", async () => {
    const addTask: TodayChange = (d) => ({ ...d, tasks: [...d.tasks, task("t2", false)] });
    const action = vi.fn().mockResolvedValueOnce({ ok: false, message: "x" }).mockResolvedValue({ ok: true });
    const d1 = todayData([task("t1", false)]);
    const { result, rerender } = renderHook(({ d }) => useTodayStore(d), { initialProps: { d: d1 } });
    await act(async () => {
      await result.current.applyOptimistic(addTask, action);
    });
    expect(result.current.data.tasks).toHaveLength(1);
    // New server data arrives before the click on "Ponów" (such as router.refresh of another action)
    rerender({ d: todayData([task("t1", false)]) });
    const retry = toastError.mock.calls.at(-1)![1].action.onClick as () => void;
    await act(async () => {
      retry();
    });
    expect(result.current.data.tasks.map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("an exception in the action also reverts the change", async () => {
    const d = todayData([task("t1", false)]);
    const { result } = renderHook(() => useTodayStore(d));
    await act(async () => {
      await result.current.applyOptimistic(check, async () => {
        throw new Error("sieć");
      });
    });
    expect(result.current.data.tasks[0].done).toBe(false);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("new server data replaces the base, and a change in progress stays applied", async () => {
    let finish: (v: { ok: true }) => void = () => {};
    const { result, rerender } = renderHook(
      ({ d }: { d: TodayData }) => useTodayStore(d),
      { initialProps: { d: todayData([task("t1", false)]) } },
    );
    act(() => {
      void result.current.applyOptimistic(
        check,
        () => new Promise((r) => (finish = r)),
      );
    });
    rerender({ d: todayData([task("t1", false), task("t2", false)]) });
    expect(result.current.data.tasks.map((t) => [t.id, t.done])).toEqual([
      ["t1", true],
      ["t2", false],
    ]);
    await act(async () => finish({ ok: true }));
  });
});

describe("useTodayStore: habits", () => {
  const TODAY = "2026-11-17";
  const isChecked = (d: TodayData) => d.checks.get("h1")?.has(TODAY) ?? false;
  const choice = (done: boolean) => ({ done, qty: null });

  it("quick clicks go one after another and the last choice stays, also when the first one's data has already arrived", async () => {
    const finishers: ((result: { ok: boolean }) => void)[] = [];
    setHabitCheck.mockImplementation(() => new Promise((r) => finishers.push(r)));
    const { result, rerender } = renderHook(({ d }) => useTodayStore(d), { initialProps: { d: todayData([]) } });
    act(() => {
      void result.current.saveHabit("h1", TODAY, choice(true));
      void result.current.saveHabit("h1", TODAY, choice(false));
    });
    expect(setHabitCheck).toHaveBeenCalledTimes(1);
    await act(async () => finishers[0]({ ok: true }));
    rerender({ d: { ...todayData([]), checks: new Map([["h1", new Set([TODAY])]]) } });
    expect(isChecked(result.current.data)).toBe(false);
    await act(async () => finishers[1]({ ok: true }));
    expect(setHabitCheck).toHaveBeenLastCalledWith("h1", TODAY, false);
    expect(isChecked(result.current.data)).toBe(false);
  });

  it("\"Ponów\" saves the failed choice but does not restore it after a newer click", async () => {
    const d = todayData([]);
    const { result } = renderHook(() => useTodayStore(d));
    setHabitCheck.mockReset().mockResolvedValueOnce({ ok: false, message: "x" }).mockResolvedValue({ ok: true });
    await act(async () => void (await result.current.saveHabit("h1", TODAY, choice(true))));
    expect(isChecked(result.current.data)).toBe(false);
    const retry = toastError.mock.calls[0][1].action.onClick as () => void;
    await act(async () => retry());
    expect(isChecked(result.current.data)).toBe(true);
    await act(async () => void (await result.current.saveHabit("h1", TODAY, choice(false))));
    await act(async () => retry());
    expect(setHabitCheck).toHaveBeenCalledTimes(3);
    expect(isChecked(result.current.data)).toBe(false);
  });
});

describe("saves of the Habits module on Today", () => {
  beforeEach(() => clearSaves());

  it("a check and a night saved in the background show at once and leave the other checks alone", async () => {
    const initial = { ...todayData([]), checks: new Map([["run", new Set(["2026-11-16"])]]) };
    const { result } = renderHook(() => useTodayStore(initial));
    const night = { date: "2026-11-17" } as HabitsPageData["sleepLogs"][number];
    act(() => {
      void save({
        scope: "habits",
        key: "water",
        change: (d: HabitsPageData) => ({ ...d, checks: [...d.checks, { habitId: "water", date: "2026-11-17" }], sleepLogs: [...d.sleepLogs, night] }),
        send: () => new Promise<null>(() => {}),
      });
    });
    expect(result.current.data.checks).toEqual(new Map([["run", new Set(["2026-11-16"])], ["water", new Set(["2026-11-17"])]]));
    expect(result.current.data.sleepLogs).toEqual([night]);
  });

  it("a click on Today wins over a check still being saved by Habits, and goes after it", async () => {
    let finish: (r: { ok: true }) => void = () => {};
    setHabitCheck.mockReset().mockResolvedValue({ ok: true });
    const initial = todayData([]);
    const { result } = renderHook(() => useTodayStore(initial));
    await act(async () => {
      void save({
        scope: "habits",
        key: "water",
        change: (d: HabitsPageData) => ({ ...d, checks: [...d.checks, { habitId: "water", date: "2026-11-17" }] }),
        send: () => new Promise<{ ok: true }>((resolve) => (finish = resolve)),
      });
      void result.current.saveHabit("water", "2026-11-17", { done: false, qty: null });
    });
    expect(result.current.data.checks.get("water")?.has("2026-11-17")).toBe(false);
    expect(setHabitCheck).not.toHaveBeenCalled();
    await act(async () => finish({ ok: true }));
    expect(setHabitCheck).toHaveBeenCalledWith("water", "2026-11-17", false);
  });
});
