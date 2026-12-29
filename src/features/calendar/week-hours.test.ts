import { describe, expect, it } from "vitest";
import type { OccStatus, TodayBlock } from "@/features/today/status-model";
import { category, templatePlan, workout } from "./fixtures";
import { hoursText, weekHours } from "./week-hours";

// Tuesday 2026-12-08; the week Mon 12-07 … Sun 12-13
const TODAY = "2026-12-08";
let n = 0;
function block(day: string, status: OccStatus, o: Partial<TodayBlock> = {}): TodayBlock {
  n += 1;
  return {
    key: `b${n}:${day}`,
    blockId: `b${n}`,
    origDate: day,
    day,
    startMin: 600,
    durationMin: 60,
    title: `Blok ${n}`,
    categoryId: null,
    tasksDone: 0,
    tasksTotal: 0,
    habitsDone: 0,
    habitsTotal: 0,
    status,
    reason: null,
    moves: 0,
    movedAt: null,
    decidedAt: null,
    ...o,
  };
}

describe("weekHours", () => {
  it("category × day: done and planned in hours, Σ, the total; blocks without a category in their own row", () => {
    const t = weekHours({
      blocks: [
        block("2026-12-07", "done", { categoryId: "s", durationMin: 120 }),
        block("2026-12-07", "missed", { categoryId: "s", durationMin: 60 }),
        block(TODAY, "partial", { categoryId: "p", durationMin: 30 }),
        block("2026-12-10", "planned", { categoryId: "p", durationMin: 240 }),
        block("2026-12-10", "planned", { durationMin: 60 }),
        block("2026-12-14", "planned", { categoryId: "s" }),
      ],
      workouts: [],
      categories: [category("s", "Studia", "#1d4ed8"), category("p", "Projekty", "#7c3aed")],
      from: "2026-12-07",
      today: TODAY,
      nowMin: 720,
    });
    expect(t.days.map((d) => `${d.label}:${d.state}`)).toEqual([
      "pn 7:past",
      "wt 8:today",
      "śr 9:plan",
      "cz 10:plan",
      "pt 11:plan",
      "sb 12:plan",
      "nd 13:plan",
    ]);
    expect(t.rows.map((r) => [r.name, r.sum])).toEqual([
      ["Projekty", { done: 0.5, plan: 4.5 }],
      ["Studia", { done: 2, plan: 3 }],
      ["Bez kategorii", { done: 0, plan: 1 }],
    ]);
    expect(t.rows[1].cells[0]).toEqual({ done: 2, plan: 3 });
    expect(t.total.cells[3]).toEqual({ done: 0, plan: 5 });
    expect(t.total.sum).toEqual({ done: 2.5, plan: 8.5 });
  });

  it("workouts join the Sport category, or get a Sport row when there is none", () => {
    const week = (categories: ReturnType<typeof category>[]) =>
      weekHours({
        blocks: [block(TODAY, "done", { categoryId: "sp" })],
        workouts: [
          workout({ date: "2026-12-07", durationMin: 45 }),
          templatePlan({ date: "2026-12-10", durationMin: 90 }),
          templatePlan({ date: "2026-12-14" }),
        ],
        categories,
        from: "2026-12-07",
        today: TODAY,
        nowMin: 720,
      }).rows.map((r) => [r.name, r.sum]);
    expect(week([category("sp", "Sport", "#15803d")])).toEqual([["Sport", { done: 1.75, plan: 3.25 }]]);
    expect(week([])).toEqual([
      ["Sport", { done: 0.75, plan: 2.25 }],
      ["Bez kategorii", { done: 1, plan: 1 }],
    ]);
  });

  it("hours keep the quarters", () => {
    expect(hoursText(35.25)).toBe("35,25");
  });
});
