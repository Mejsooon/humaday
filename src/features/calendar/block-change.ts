// What a block save changes on the screen before the server answers: the same plan (planScopeChange) that the action runs
import type { IsoDate } from "@/components/controls/calendar-math";
import type { BlockProject, CalendarData } from "./load-calendar";
import type { BlockRow, ExceptionRow, Occurrence, Recurrence } from "./occurrences";
import { planScopeChange, type BlockPatch, type Scope } from "./scope";
import { normalizeSeriesStart } from "./series-start";
import { addDays } from "./view-range";

export type BlockData = Pick<CalendarData, "blocks" | "exceptions" | "tasks" | "statuses" | "blockProjects">;
export type BlockChange = (data: BlockData) => BlockData;

const UNTIL_ERROR = "Koniec powtarzania nie może być przed początkiem.";
const MIDNIGHT_ERROR = "Blok nie może przechodzić przez północ.";

const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}:00`;
const noteOf = (note: string | null) => (note?.trim() ? note : null);

function withProject(projects: BlockData["blockProjects"], blockId: string, project: BlockProject | null | undefined) {
  const next = new Map(projects);
  if (project) next.set(blockId, project);
  else next.delete(blockId);
  return next;
}

export function addBlock(
  id: string,
  b: { title: string; categoryId: string | null; date: IsoDate; startMin: number; durationMin: number; recurrence: Recurrence | null; note: string; remind: boolean },
  project: BlockProject | null = null,
): BlockChange {
  const row: BlockRow = {
    id,
    user_id: "",
    title: b.title,
    category_id: b.categoryId,
    note: noteOf(b.note),
    start_local: `${normalizeSeriesStart(b.date, b.recurrence)}T${clock(b.startMin)}`,
    duration_min: b.durationMin,
    timezone: "",
    recurrence: b.recurrence,
    remind: b.remind,
    created_at: null,
    updated_at: null,
  };
  return (d) =>
    d.blocks.some((x) => x.id === id) ? d : { ...d, blocks: [...d.blocks, row], blockProjects: project ? withProject(d.blockProjects, id, project) : d.blockProjects };
}

// `newId` stands for the series that a split makes, until the server gives the real one. message = the server would
// refuse this change.
export function changeBlock(input: {
  block: BlockRow;
  occurrence: Occurrence;
  scope: Scope;
  patch?: BlockPatch;
  delete?: boolean;
  project?: BlockProject | null;
  newId: string;
}): { change: BlockChange; splits: boolean; startDay?: IsoDate } | { message: string } {
  const { block, occurrence, scope, patch = {}, project, newId } = input;
  const id = block.id;
  const blockDay = block.start_local.slice(0, 10);
  const blockStart = Number(block.start_local.slice(11, 13)) * 60 + Number(block.start_local.slice(14, 16));
  if (!input.delete) {
    const base = scope === "this" ? occurrence : { startMin: blockStart, durationMin: block.duration_min };
    if ((patch.startMin ?? base.startMin) + (patch.durationMin ?? base.durationMin) > 1440) return { message: MIDNIGHT_ERROR };
  }
  const plan = planScopeChange({ block, occurrence, scope, patch, delete: input.delete });
  const done = (change: BlockChange, splits = false) => ({ change, splits });

  if (plan.kind === "reject") return { message: plan.message };

  if (plan.kind === "deleteBlock") return done((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== id) }));

  if (plan.kind === "deleteTasksAndCancel" || plan.kind === "upsertException" || plan.kind === "deleteException") {
    const date = plan.kind === "upsertException" ? plan.row.occurrence_date : plan.date;
    const row: ExceptionRow | null =
      plan.kind === "upsertException"
        ? { ...plan.row, trip_id: null }
        : plan.kind === "deleteException"
          ? null
          : { block_id: id, user_id: block.user_id, occurrence_date: date, kind: "cancelled", new_start_local: null, new_duration_min: null, new_title: null, trip_id: null };
    const day = row?.new_start_local?.slice(0, 10) ?? date;
    const isHere = (x: { block_id: string | null; occurrence_date: string | null }) => x.block_id === id && x.occurrence_date === date;
    return done((d) => ({
      ...d,
      exceptions: [...d.exceptions.filter((e) => !isHere(e)), ...(row ? [row] : [])],
      tasks: plan.kind === "deleteTasksAndCancel" ? d.tasks.filter((t) => !isHere(t)) : d.tasks.map((t) => (isHere(t) ? { ...t, due_date: day } : t)),
    }));
  }

  if (plan.kind === "updateBlock") {
    const p = plan.patch;
    const recurrence = p.recurrence !== undefined ? p.recurrence : (block.recurrence as Recurrence | null);
    const moves = p.date !== undefined || p.startMin !== undefined || p.recurrence !== undefined;
    const day = moves ? normalizeSeriesStart(p.date ?? blockDay, recurrence) : blockDay;
    if (recurrence?.until !== undefined && recurrence.until < day) return { message: UNTIL_ERROR };
    // The status and tasks of a one-off block follow it to another day
    const follows = block.recurrence === null && p.recurrence === undefined && day !== blockDay;
    const change: BlockChange = (d) => ({
      blocks: d.blocks.map((b) =>
        b.id !== id
          ? b
          : {
              ...b,
              title: p.title ?? b.title,
              category_id: p.categoryId !== undefined ? p.categoryId : b.category_id,
              note: p.note !== undefined ? noteOf(p.note) : b.note,
              remind: p.remind ?? b.remind,
              duration_min: p.durationMin ?? b.duration_min,
              recurrence: p.recurrence !== undefined ? p.recurrence : b.recurrence,
              start_local: moves ? `${day}T${p.startMin === undefined ? b.start_local.slice(11, 19) : clock(p.startMin)}` : b.start_local,
            },
      ),
      exceptions: p.recurrence === null ? d.exceptions.filter((e) => e.block_id !== id) : d.exceptions,
      statuses: follows ? d.statuses.map((s) => (s.blockId === id && s.date === blockDay ? { ...s, date: day } : s)) : d.statuses,
      tasks: follows ? d.tasks.map((t) => (t.block_id === id ? { ...t, occurrence_date: day, due_date: day } : t)) : d.tasks,
      blockProjects: p.project !== undefined ? withProject(d.blockProjects, id, project) : d.blockProjects,
    });
    return { change, splits: false, startDay: block.recurrence !== null && patch.date !== undefined && day !== blockDay ? day : undefined };
  }

  // The same steps as split_block_series
  const { from } = plan;
  const recurrence = patch.recurrence !== undefined ? patch.recurrence : (block.recurrence as Recurrence | null);
  if (!plan.delete) {
    if (recurrence?.until !== undefined && recurrence.until < from) return { message: UNTIL_ERROR };
    if (patch.recurrence && normalizeSeriesStart(from, patch.recurrence) !== from) return { message: "Nowe powtarzanie musi obejmować ten dzień." };
  }
  const retimed = patch.startMin !== undefined || patch.durationMin !== undefined || patch.recurrence !== undefined;
  return done((d) => {
    const old = d.blocks.find((b) => b.id === id);
    if (!old) return d;
    const ended = { ...old, recurrence: { ...(old.recurrence as Recurrence), until: addDays(from, -1) } };
    const others = d.blocks.filter((b) => b.id !== id);
    if (plan.delete)
      return { ...d, blocks: [...others, ended], tasks: d.tasks.filter((t) => !(t.block_id === id && t.occurrence_date !== null && t.occurrence_date >= from)) };
    const next: BlockRow = {
      ...old,
      id: newId,
      title: patch.title ?? old.title,
      category_id: patch.categoryId !== undefined ? patch.categoryId : old.category_id,
      note: patch.note !== undefined ? noteOf(patch.note) : old.note,
      remind: patch.remind ?? old.remind,
      duration_min: patch.durationMin ?? old.duration_min,
      recurrence,
      start_local: `${from}T${patch.startMin === undefined ? old.start_local.slice(11, 19) : clock(patch.startMin)}`,
    };
    return {
      blocks: [...others, ended, next],
      exceptions: d.exceptions.flatMap((e) =>
        e.block_id !== id || e.occurrence_date < from ? e : recurrence === null || (retimed && e.kind === "modified") ? [] : { ...e, block_id: newId },
      ),
      statuses: d.statuses.map((s) => (s.blockId === id && s.date >= from ? { ...s, blockId: newId } : s)),
      tasks: d.tasks.map((t) => (t.block_id === id && t.occurrence_date !== null && t.occurrence_date >= from ? { ...t, block_id: newId, ...(retimed && { due_date: t.occurrence_date }) } : t)),
      blockProjects: withProject(d.blockProjects, newId, patch.project !== undefined ? project : d.blockProjects.get(id)),
    };
  }, !plan.delete);
}

// For an undo or a delete: the block is read when the change is applied, so its changes made in the meantime stay
export function changeBlockLater(input: Omit<Parameters<typeof changeBlock>[0], "block" | "newId">): BlockChange {
  const { blockId } = input.occurrence;
  return (d) => {
    const block = d.blocks.find((b) => b.id === blockId);
    const planned = block && changeBlock({ ...input, block, newId: blockId });
    return planned && "change" in planned ? planned.change(d) : d;
  };
}
