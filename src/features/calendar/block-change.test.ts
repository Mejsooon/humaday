import { describe, expect, it } from "vitest";

import { addBlock, changeBlock, changeBlockLater, type BlockData } from "./block-change";
import { expandOccurrences, type BlockRow, type Occurrence } from "./occurrences";

// Every Tuesday at 8:00 from 10 November
const series: BlockRow = {
  id: "b1", user_id: "u1", title: "Algebra", category_id: null, note: null, start_local: "2026-11-10T08:00:00", duration_min: 60,
  timezone: "Europe/Warsaw", recurrence: { freq: "weekly" }, remind: false, created_at: null, updated_at: null,
};
const task = (id: string, date: string) => ({
  id, user_id: "u1", title: id, done: false, done_at: null, due_date: date, block_id: "b1", occurrence_date: date, position: 0, created_at: null, project_task_id: null,
});
const dataWith = (block: BlockRow): BlockData => ({ blocks: [block], exceptions: [], tasks: [task("t1", "2026-11-17"), task("t2", "2026-11-24")], statuses: [], blockProjects: new Map() });
const occurrencesOf = (d: BlockData) => expandOccurrences(d.blocks, d.exceptions, "2026-11-09", "2026-11-30");
const occurrenceOn = (d: BlockData, date: string) => occurrencesOf(d).find((o) => o.date === date) as Occurrence;
const days = (d: BlockData) => occurrencesOf(d).map((o) => `${o.date} ${o.startMin} ${o.title}`).sort();

describe("changeBlock", () => {
  it("\"only this\" moves one occurrence and the due date of its tasks", () => {
    const d = dataWith(series);
    const planned = changeBlock({ block: series, occurrence: occurrenceOn(d, "2026-11-17"), scope: "this", patch: { date: "2026-11-18", startMin: 600 }, newId: "n" });
    if ("message" in planned) throw new Error(planned.message);
    const next = planned.change(d);
    expect(days(next)).toEqual(["2026-11-10 480 Algebra", "2026-11-18 600 Algebra", "2026-11-24 480 Algebra"]);
    expect(next.tasks.map((t) => t.due_date)).toEqual(["2026-11-18", "2026-11-24"]);
  });

  it("\"this and following\" splits the series, and the later tasks go to the new one", () => {
    const d = dataWith(series);
    const planned = changeBlock({ block: series, occurrence: occurrenceOn(d, "2026-11-17"), scope: "following", patch: { startMin: 600 }, newId: "n" });
    if ("message" in planned) throw new Error(planned.message);
    expect(planned.splits).toBe(true);
    const next = planned.change(d);
    expect(days(next)).toEqual(["2026-11-10 480 Algebra", "2026-11-17 600 Algebra", "2026-11-24 600 Algebra"]);
    expect(next.tasks.map((t) => t.block_id)).toEqual(["n", "n"]);
  });

  it("a one-off block takes its tasks and status to another day", () => {
    const block = { ...series, recurrence: null, start_local: "2026-11-17T08:00:00" };
    const d: BlockData = { ...dataWith(block), tasks: [task("t1", "2026-11-17")], statuses: [{ blockId: "b1", date: "2026-11-17", status: "done", reason: null, moves: 0, movedAt: null, decidedAt: null }] };
    const planned = changeBlock({ block, occurrence: occurrenceOn(d, "2026-11-17"), scope: "all", patch: { date: "2026-11-19" }, newId: "n" });
    if ("message" in planned) throw new Error(planned.message);
    const next = planned.change(d);
    expect(next.tasks[0]).toMatchObject({ occurrence_date: "2026-11-19", due_date: "2026-11-19" });
    expect(next.statuses[0].date).toBe("2026-11-19");
  });

  it("refuses what the server refuses: a block over midnight", () => {
    const d = dataWith(series);
    expect(changeBlock({ block: series, occurrence: occurrenceOn(d, "2026-11-17"), scope: "this", patch: { startMin: 1410 }, newId: "n" })).toEqual({ message: "Blok nie może przechodzić przez północ." });
  });

  it("deleting one occurrence leaves the rest of the series", () => {
    const d = dataWith(series);
    const next = changeBlockLater({ occurrence: occurrenceOn(d, "2026-11-17"), scope: "this", delete: true })(d);
    expect(days(next)).toEqual(["2026-11-10 480 Algebra", "2026-11-24 480 Algebra"]);
    expect(next.tasks.map((t) => t.id)).toEqual(["t2"]);
  });
});

it("a new weekdays series added on a Saturday starts on Monday, and adding it again changes nothing", () => {
  const add = addBlock("n", { title: "Kod", categoryId: null, date: "2026-11-21", startMin: 600, durationMin: 60, recurrence: { freq: "weekdays" }, note: " ", remind: true });
  const next = add({ ...dataWith(series), blocks: [] });
  expect(occurrencesOf(next)[0].date).toBe("2026-11-23");
  expect(next.blocks[0].note).toBeNull();
  expect(add(next)).toBe(next);
});
