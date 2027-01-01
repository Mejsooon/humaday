import { describe, expect, it } from "vitest";

import { addItem, changeItem, newItem, runFields, schedule } from "./sport-changes";
import { run, sportData } from "./sport-test-data";

const input = { kind: "easy" as const, date: "2026-11-18", start: "23:30", distanceKm: 8, durationS: null as number | null, difficulty: null, note: "", showInCalendar: true, plannedMin: null, feeling: null };

describe("the list of workouts before the server answers", () => {
  it("a session takes the place of its template occurrence, and adding it again changes nothing", () => {
    const { items } = sportData();
    const occurrence = items.find((i) => i.sessionId === null)!;
    const session = newItem("gym", { date: occurrence.date, startMin: 600, title: "Push", planned: true, templateId: occurrence.templateId, templateDate: occurrence.date });
    const added = addItem(items, session);
    expect(added).toHaveLength(items.length);
    expect(added).not.toContain(occurrence);
    expect(addItem(added, session)).toBe(added);
  });

  it("a moved workout goes to its place in time; an unknown key leaves the list alone", () => {
    const items = [run("a", "2026-11-17"), run("b", "2026-11-18")];
    expect(changeItem(items, ["s:a"], (i) => ({ ...i, date: "2026-11-19" })).map((i) => i.sessionId)).toEqual(["b", "a"]);
    expect(changeItem(items, ["s:x"], () => null)).toBe(items);
  });

  it("a block past midnight ends the next day", () => {
    expect(schedule("2026-11-18", 1410, 60)).toMatchObject({ startLocal: "2026-11-18T23:30:00", endLocal: "2026-11-19T00:30:00" });
  });

  it("an edited plan keeps its block and a result keeps the weight of its day", () => {
    const plan = run("a", "2026-11-18", { planned: true, durationMin: 45, endLocal: "2026-11-18T08:15:00", skippedAt: "2026-11-18T10:00:00Z" });
    expect(runFields(input, plan, 70)).toMatchObject({ durationMin: 45, planned: true, kcal: null });
    expect(runFields(input, plan, 70)).not.toHaveProperty("skippedAt");
    const done = { ...input, durationS: 2700 };
    expect(runFields(done, plan, 70)).toMatchObject({ durationMin: 45, planned: false, weightKg: 70, skippedAt: null });
    expect(runFields(done, run("a", "2026-11-18", { weightKg: 80 }), 70)).toMatchObject({ weightKg: 80 });
  });
});
