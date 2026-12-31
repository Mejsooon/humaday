"use client";

// The checks and amounts of habit days: a change shows at once and the save runs in the background
import { useMemo } from "react";

import type { IsoDate } from "@/components/controls/calendar-math";
import type { ActionResult } from "@/lib/action-result";
import { afterSaves, save as saveInBackground } from "@/lib/saves";
import { setHabitCheck, setHabitProgress } from "./actions";
import { HABITS_SCOPE, useHabitSaves } from "./habit-saves";
import type { HabitQty, HabitsPageData } from "./load-habits";
import type { Checks } from "./model";

// qty = the amount of a habit with an amount goal (setHabitProgress), null = an ordinary check (setHabitCheck). undoes
// = the save that the undo reverts: a day checked again gets the minutes which that save removed
export type DayValue = { done: boolean; qty: number | null; undoes?: Promise<{ removedMinutes?: number }> };
type Change = DayValue & { habitId: string; date: IsoDate };
type Data = { checks: Checks; progress: HabitQty[] };

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

export function toChecks(list: HabitsPageData["checks"]): Checks {
  const map: Checks = new Map();
  for (const { habitId, date } of list) {
    const dates = map.get(habitId) ?? new Set<IsoDate>();
    dates.add(date);
    map.set(habitId, dates);
  }
  return map;
}

// An ordinary check deletes the amount, as the server actions do; an entered one stays, also minutes above the goal
function changeProgress(progress: HabitQty[], { habitId, date, qty }: Change): HabitQty[] {
  const rest = progress.filter((p) => p.habitId !== habitId || p.date !== date);
  return qty ? [...rest, { habitId, date, qty }] : rest;
}

// Does not mutate the previous state, because React compares references
export function applyChange({ checks, progress }: Data, change: Change): Data {
  const map = new Map(checks);
  const dates = new Set(checks.get(change.habitId) ?? []);
  if (change.done) dates.add(change.date);
  else dates.delete(change.date);
  map.set(change.habitId, dates);
  return { checks: map, progress: changeProgress(progress, change) };
}

async function sendDay({ habitId, date, done, qty, undoes }: Change) {
  // The save being undone has already finished (it went earlier in the same queue), so this does not wait for the
  // network
  const minutes = undoes && (await undoes).removedMinutes;
  if (qty !== null) return setHabitProgress(habitId, date, qty);
  return minutes === undefined ? setHabitCheck(habitId, date, done) : setHabitCheck(habitId, date, done, minutes);
}

// The key "habit|day" → the choice that waits for the running save to finish
type Entry = { waiting: { change: Change; resolve: (result: DayResult) => void } | null };
export type DayQueue = Map<string, Entry>;
// superseded = there is a newer choice for this day, so this one has nothing left to announce (no toast)
export type DayResult = (ActionResult & { removedMinutes?: number }) | { ok: false; message: string; superseded: true };
const SUPERSEDED = { ok: false, message: "", superseded: true } as const;

// Shared by the calendar and the today screen: saves of one day go in order, and of the waiting clicks only the
// newest is sent.
export function saveDay(queue: DayQueue, change: Change): Promise<DayResult> {
  const key = `${change.habitId}|${change.date}`;
  return new Promise((resolve) => {
    const running = queue.get(key);
    if (running) {
      running.waiting?.resolve(SUPERSEDED);
      running.waiting = { change, resolve };
      return;
    }
    const entry: Entry = { waiting: { change, resolve } };
    queue.set(key, entry);
    void (async () => {
      for (let next = entry.waiting; next; next = entry.waiting) {
        entry.waiting = null;
        let result: DayResult;
        try {
          // A redirect to the login page may return an empty result
          // After the checks from the Habits screens, which may still be on their way
          const { change: day } = next;
          result = (await afterSaves(day.habitId, () => sendDay(day))) ?? { ok: false, message: SAVE_ERROR };
        } catch {
          result = { ok: false, message: SAVE_ERROR };
        }
        next.resolve(!result.ok && entry.waiting ? SUPERSEDED : result);
      }
      queue.delete(key);
    })();
  });
}

// `data` = the server data with every change of the habits that is still being saved
export function useHabitsStore<D extends HabitsPageData>(server: D) {
  const data = useHabitSaves(server);
  const checks = useMemo(() => toChecks(data.checks), [data.checks]);

  // The queue shows an error, so the caller only takes back its own toast. `ok` tells about the first try, and
  // `removedMinutes` also comes from one after "Ponów": the undo waits for it.
  async function save(habitId: string, date: IsoDate, value: DayValue): Promise<{ ok: boolean; removedMinutes?: number }> {
    const change: Change = { ...value, habitId, date };
    const result: { ok: boolean; removedMinutes?: number } = { ok: false };
    result.ok = await saveInBackground({
      scope: HABITS_SCOPE,
      // The whole habit: a new one must be saved before its checks
      key: habitId,
      change: (d: HabitsPageData) => {
        const rest = d.checks.filter((c) => c.habitId !== habitId || c.date !== date);
        return { ...d, checks: change.done ? [...rest, { habitId, date }] : rest, progress: changeProgress(d.progress, change) };
      },
      send: async () => {
        const sent = await sendDay(change);
        // A repeated save finds nothing left to remove
        if (sent?.ok) result.removedMinutes = sent.removedMinutes ?? result.removedMinutes;
        return sent;
      },
    });
    return result;
  }

  // A click reverses what the user sees right now
  const toggle = (habitId: string, date: IsoDate) =>
    save(habitId, date, { done: !(checks.get(habitId)?.has(date) ?? false), qty: null });

  return { data, checks, progress: data.progress, save, toggle };
}
