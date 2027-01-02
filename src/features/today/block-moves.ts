"use client";

// Moving and extending a block from Today and Calendar
import type { IsoDate } from "@/components/controls/calendar-math";
import { changeOccurrence } from "@/features/calendar/actions";
import { addBlock, changeBlockLater, type BlockChange, type BlockData } from "@/features/calendar/block-change";
import { saveBlock } from "@/features/calendar/block-saves";
import type { Occurrence } from "@/features/calendar/occurrences";
import type { BlockPatch } from "@/features/calendar/scope";
import { moveOccurrence } from "./status-actions";
import type { BlockStatusRow, TodayBlock } from "./status-model";

export function setStatusRow(row: BlockStatusRow): BlockChange {
  return (d) => ({ ...d, statuses: [...d.statuses.filter((s) => !(s.blockId === row.blockId && s.date === row.date)), row] });
}

const placeOccurrence = (o: Occurrence, date: IsoDate, patch: BlockPatch) =>
  changeBlockLater({ occurrence: { ...o, key: `${o.blockId}:${date}` }, scope: "this", patch });

// What a move of the whole block changes, also for the day summary, which saves all its moves in one action
export function moveChange(b: TodayBlock, o: Occurrence, to: { date: IsoDate; startMin: number }): BlockChange {
  const later = to.date > b.day;
  const place = placeOccurrence(o, b.origDate, to);
  const row = setStatusRow({
    blockId: b.blockId,
    // A series occurrence keeps its key, a one-off block gets the new date
    date: o.recurring ? b.origDate : to.date,
    status: null,
    reason: null,
    decidedAt: null,
    moves: b.moves + (later ? 1 : 0),
    movedAt: later ? new Date().toISOString() : b.movedAt,
  });
  return (d) => row(place(d));
}

// "rest" moves only the open tasks to a new block
export function saveMove(
  { data, block: b, occurrence: o, to, scope }: { data: BlockData; block: TodayBlock; occurrence: Occurrence; to: { date: IsoDate; startMin: number }; scope: "all" | "rest" },
  onSaved: () => void,
) {
  const newId = crypto.randomUUID();

  let change: BlockChange;
  if (scope === "all") {
    change = moveChange(b, o, to);
  } else {
    const add = addBlock(newId, { ...o, ...to, note: o.note ?? "", recurrence: null }, data.blockProjects.get(b.blockId));
    const row = setStatusRow({ blockId: b.blockId, date: b.origDate, status: "done", reason: null, decidedAt: new Date().toISOString(), moves: b.moves + (to.date > b.day ? 1 : 0), movedAt: to.date > b.day ? new Date().toISOString() : b.movedAt });
    change = (d) =>
      row(
        add({
          ...d,
          tasks: d.tasks.map((t) => (t.block_id === b.blockId && t.occurrence_date === b.origDate && !t.done ? { ...t, block_id: newId, occurrence_date: to.date, due_date: to.date } : t)),
        }),
      );
  }
  return saveBlock({
    blockId: b.blockId,
    change,
    // The new block waits in the same queue until it exists
    splitId: scope === "rest" ? newId : undefined,
    send: (id) => moveOccurrence({ blockId: id, date: b.origDate, to, scope, newId, currentDay: true }),
    onSaved,
  });
}

export function saveExtension({ block: b, occurrence: o }: { block: TodayBlock; occurrence: Occurrence }, minutes: number) {
  const durationMin = b.durationMin + minutes;
  return saveBlock({
    blockId: b.blockId,
    change: placeOccurrence(o, b.origDate, { durationMin }),
    // The new length, not "15 more": sending it again must not extend the block twice
    send: (id) => changeOccurrence({ blockId: id, date: b.origDate, scope: "this", patch: { durationMin }, currentDay: true }),
  });
}
