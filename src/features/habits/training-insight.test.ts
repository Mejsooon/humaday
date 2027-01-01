import { describe, expect, it } from "vitest";
import { addDays } from "@/features/calendar/view-range";
import type { SleepLog } from "./sleep";
import { trainingInsight, type Training } from "./training-insight";

const TODAY = "2026-11-17";

const makeNight = (date: string, min: number): SleepLog => {
  const end = (23 * 60 + min) % 1440;
  return { date, sleptAt: "23:00", wokeAt: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`, minutes: null, feeling: null, tags: [], note: null, wakeups: null };
};
type Night = [min: number, ...kinds: Training["kind"][]];
// Night i has its wake-up i days ago; its trainings were done on the day before
const sample = (nights: Night[]) => ({
  logs: nights.map(([min], i) => makeNight(addDays(TODAY, -i), min)),
  trainings: nights.flatMap(([, ...kinds], i) => kinds.map((kind): Training => ({ kind, date: addDays(TODAY, -i - 1), planned: false }))),
});
const insight = (nights: Night[]) => {
  const { logs, trainings } = sample(nights);
  return trainingInsight(trainings, logs, TODAY);
};
const times = (n: number, night: Night): Night[] => Array.from({ length: n }, () => night);

describe("trainingInsight", () => {
  it("nights with only a length count like the others", () => {
    const { logs, trainings } = sample([...times(3, [450, "run"]), ...times(7, [420])]);
    const lengths = logs.map((l, i): SleepLog => ({ ...l, sleptAt: null, wokeAt: null, minutes: i < 3 ? 450 : 420 }));
    expect(trainingInsight(trainings, lengths, TODAY).run).toMatchObject({ state: "ready", outcome: "longer", diffMin: 30 });
  });

  it.each([
    [450, "longer", 30],
    [430, "longer", 10],
    [429, "same", 9],
    [411, "same", -9],
    [410, "shorter", -10],
  ])("sleep of %i min after a run against 420 is %s", (min, outcome, diffMin) => {
    expect(insight([...times(3, [min, "run"]), ...times(7, [420])]).run).toEqual({ state: "ready", outcome, withMin: min, withoutMin: 420, diffMin, nights: 10, withN: 3, withoutN: 7 });
  });

  it("9 nights are too few, 10 are enough", () => {
    expect(insight([...times(4, [480, "run"]), ...times(5, [420])]).run).toEqual({ state: "collecting", nights: 9, withN: 4, withoutN: 5, missing: { nights: 1, with: 0, without: 0 } });
    expect(insight([...times(4, [480, "run"]), ...times(6, [420])]).run.state).toBe("ready");
  });

  it("each group needs 3 nights", () => {
    expect(insight([...times(2, [480, "run"]), ...times(8, [420])]).run).toMatchObject({ state: "collecting", withN: 2, missing: { nights: 0, with: 1, without: 0 } });
    expect(insight([...times(8, [480, "run"]), ...times(2, [420])]).run).toMatchObject({ state: "collecting", withoutN: 2, missing: { nights: 0, with: 0, without: 1 } });
  });

  it("a day with both counts in both, and a day with only the other one in neither group", () => {
    const { run, gym } = insight([...times(3, [480, "run", "gym"]), ...times(2, [300, "gym"]), ...times(5, [420])]);
    expect(run).toMatchObject({ outcome: "longer", withMin: 480, withN: 3, withoutN: 5 });
    expect(gym).toMatchObject({ outcome: "shorter", withMin: 408, diffMin: -12, withN: 5, withoutN: 5 });
  });

  it("two runs on one day are one night", () => {
    expect(insight([...times(3, [480, "run", "run"]), ...times(7, [420])]).run).toMatchObject({ withN: 3 });
  });

  it("only done trainings count, and a night belongs to the day before its wake-up", () => {
    const { logs, trainings } = sample([...times(3, [480, "run"]), ...times(7, [420])]);
    expect(trainingInsight(trainings.map((t) => ({ ...t, planned: true })), logs, TODAY).run).toMatchObject({ withN: 0, withoutN: 10 });
    expect(trainingInsight([{ kind: "run", date: TODAY, planned: false }], logs, TODAY).run).toMatchObject({ withN: 0, withoutN: 10 });
  });

  it("days without a night and nights before the last 30 days count for nothing", () => {
    const { logs, trainings } = sample([...times(3, [480, "run"]), ...times(7, [420])]);
    const old = [...logs, makeNight(addDays(TODAY, -30), 900)];
    expect(trainingInsight([...trainings, { kind: "run", date: addDays(TODAY, -20), planned: false }, { kind: "run", date: addDays(TODAY, -31), planned: false }], old, TODAY).run).toMatchObject({ nights: 10, withN: 3, withMin: 480 });
  });
});
