import type { IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import type { SportItem } from "@/features/sport/model";
import { average, MIN_DIFF, MIN_GROUP, MIN_NIGHTS, nightsInWindow } from "./insight";
import type { SleepLog } from "./sleep";

export type Training = Pick<SportItem, "kind" | "date" | "planned">;
type Counts = { nights: number; withN: number; withoutN: number };
export type TrainingInsight =
  | ({ state: "collecting"; missing: { nights: number; with: number; without: number } } & Counts)
  | ({ state: "ready"; outcome: "longer" | "shorter" | "same"; withMin: number; withoutMin: number; diffMin: number } & Counts);

// Training on day D goes with the night whose wake-up date is D+1. D is the calendar day on which it started, as in the
// whole app, also shortly after midnight.
export function trainingInsight(trainings: Training[], logs: SleepLog[], today: IsoDate): Record<"run" | "gym", TrainingInsight> {
  const nights = nightsInWindow(logs, today);
  const daysOf = (kind: Training["kind"]) => new Set(trainings.filter((t) => t.kind === kind && !t.planned).map((t) => t.date));
  const days = { run: daysOf("run"), gym: daysOf("gym") };
  const after = (isIn: (day: IsoDate) => boolean) => [...nights].flatMap(([date, min]) => (isIn(addDays(date, -1)) ? [min] : []));
  const without = after((day) => !days.run.has(day) && !days.gym.has(day));

  const compare = (kind: "run" | "gym"): TrainingInsight => {
    const withMins = after((day) => days[kind].has(day));
    const counts = { nights: nights.size, withN: withMins.length, withoutN: without.length };
    const missing = { nights: Math.max(0, MIN_NIGHTS - counts.nights), with: Math.max(0, MIN_GROUP - counts.withN), without: Math.max(0, MIN_GROUP - counts.withoutN) };
    if (missing.nights + missing.with + missing.without > 0) return { state: "collecting", ...counts, missing };
    const [withMin, withoutMin] = [average(withMins), average(without)];
    const diffMin = withMin - withoutMin;
    return { state: "ready", outcome: Math.abs(diffMin) < MIN_DIFF ? "same" : diffMin > 0 ? "longer" : "shorter", withMin, withoutMin, diffMin, ...counts };
  };
  return { run: compare("run"), gym: compare("gym") };
}
