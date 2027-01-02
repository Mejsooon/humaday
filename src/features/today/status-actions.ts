"use server";

// Confirming and moving block occurrences on Today. `date` is always the ORIGINAL date of the occurrence (the key in
// block_statuses, tasks and block_exceptions).
import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";

import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import { pastMoment } from "@/lib/time/past-moment";
import { safeTimezone } from "@/lib/time/timezones";
import { todayIso, type IsoDate } from "@/components/controls/calendar-math";
import { changeOccurrence } from "@/features/calendar/actions";
import { loadCurrentOccurrence, loadOccurrence } from "@/features/calendar/load-occurrence";
import { minutesNow } from "@/features/calendar/load-calendar";
import { moveToEnd } from "@/features/tasks/order";
import { awayClock } from "./away-clock";
import type { MissReason } from "./status-model";
import {
  finishBlockSchema,
  moveOccurrenceSchema,
  SAVE_ERROR,
  saveDaySummarySchema,
  setBlockStatusSchema,
  templateSchema,
} from "./status-schemas";

const ON_OCCURRENCE = { onConflict: "block_id,occurrence_date" };

// Sets or clears (null) the status of an occurrence that has already started. Leaves the move counter alone. On an old
// database (a check without 'partial', error 23514) "partial" is saved as "done" with the `fallback` flag. `at`: when
// the user decided, if the phone sends it later.
export async function setBlockStatus(input: {
  blockId: string;
  date: IsoDate;
  status: "done" | "partial" | "missed" | null;
  reason?: MissReason | null;
  at?: string;
  currentDay?: boolean;
}): Promise<ActionResult & { fallback?: true }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const parsed = setBlockStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  }
  const data = parsed.data;

  const [loaded, { data: profile, error: profileError }, away] = await Promise.all([
    // A failed query must not look like a refusal: only SAVE_ERROR is sent again
    (data.currentDay ? loadCurrentOccurrence(supabase, data.blockId, data.date) : loadOccurrence(supabase, data.blockId, data.date, { strict: true })).catch(() => "failed" as const),
    supabase.from("profiles").select("timezone").eq("user_id", user.id).maybeSingle(),
    awayClock(supabase, user.id),
  ]);
  if (loaded === "failed" || profileError) return { ok: false, message: SAVE_ERROR };
  if (!loaded) return { ok: false, message: "Nie znaleziono tego wystąpienia." };
  const { occurrence } = loaded;
  data.date = occurrence.key.slice(-10);
  const timezone = safeTimezone(profile?.timezone);
  // The day and start of the occurrence after a possible move; during a trip the destination time also decides
  const notStarted = (clock: { today: IsoDate; nowMin: number }) => occurrence.date > clock.today || (occurrence.date === clock.today && clock.nowMin < occurrence.startMin);
  // "Pomiń dzisiaj" and its undo: a block of today can be given up before it starts
  const isSkip = data.status === "missed" || data.status === null;
  const isToday = [todayIso(timezone), away?.today].includes(occurrence.date);
  if (!(isSkip && isToday) && notStarted({ today: todayIso(timezone), nowMin: minutesNow(timezone) }) && notStarted(away ?? { today: "", nowMin: 0 })) {
    return { ok: false, message: "Ten blok jeszcze się nie zaczął." };
  }

  const row = {
    block_id: data.blockId,
    user_id: user.id,
    occurrence_date: data.date,
    status: data.status,
    reason: data.status === "missed" ? (data.reason ?? null) : null,
    decided_at: data.status === null ? null : pastMoment(data.at),
  };
  let { error } = await supabase.from("block_statuses").upsert(row, ON_OCCURRENCE);
  const fallback = error?.code === "23514" && data.status === "partial";
  if (fallback) ({ error } = await supabase.from("block_statuses").upsert({ ...row, status: "done" }, ON_OCCURRENCE));
  if (error) return { ok: false, message: SAVE_ERROR };

  refreshApp();
  return fallback ? { ok: true, fallback: true } : { ok: true };
}

// Moves an occurrence: the whole block ("all", like a move in the calendar) or only the open tasks to a new one-off
// block ("rest", the original is marked as done).
export async function moveOccurrence(input: {
  blockId: string;
  date: IsoDate;
  to: { date: IsoDate; startMin: number };
  scope: "all" | "rest";
  // Id for the new block of the open tasks: sending the same move again then makes no second one
  newId?: string;
  currentDay?: boolean;
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const parsed = moveOccurrenceSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  }
  const data = parsed.data;

  const loaded = await (data.currentDay ? loadCurrentOccurrence(supabase, data.blockId, data.date).catch(() => "failed" as const) : loadOccurrence(supabase, data.blockId, data.date));
  if (loaded === "failed") return { ok: false, message: SAVE_ERROR };
  if (!loaded) {
    // A moved one-off block has a key with the new date: a second click is not an error
    const alreadyThere = await loadOccurrence(supabase, data.blockId, data.to.date);
    if (alreadyThere && !alreadyThere.occurrence.recurring && alreadyThere.occurrence.startMin === data.to.startMin) {
      return { ok: true };
    }
    return { ok: false, message: "Nie znaleziono tego wystąpienia." };
  }
  const { block, occurrence } = loaded;
  data.date = occurrence.key.slice(-10);

  // The occurrence is already in this slot (such as a second click): nothing to do
  if (occurrence.date === data.to.date && occurrence.startMin === data.to.startMin) {
    return { ok: true };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  const timezone = safeTimezone(profile?.timezone);
  const hasPassed = (clock: { today: IsoDate; nowMin: number }) => data.to.date < clock.today || (data.to.date === clock.today && data.to.startMin < clock.nowMin);
  if (hasPassed({ today: todayIso(timezone), nowMin: minutesNow(timezone) }) && hasPassed((await awayClock(supabase, user.id)) ?? { today: "9999-12-31", nowMin: 0 })) {
    return { ok: false, message: "Wybierz termin w przyszłości." };
  }

  // The move counter is read before the change, because a one-off block changes the date in its key
  const { data: row } = await supabase
    .from("block_statuses")
    .select("moves, moved_at")
    .eq("block_id", data.blockId)
    .eq("occurrence_date", data.date)
    .maybeSingle();
  const now = new Date().toISOString();
  // Only a later day counts, as in changeOccurrence
  const isLater = data.to.date > occurrence.date;
  const moves = (row?.moves ?? 0) + (isLater ? 1 : 0);
  const movedAt = isLater ? now : (row?.moved_at ?? null);

  if (data.scope === "all") {
    const result = await changeOccurrence({
      blockId: data.blockId,
      date: data.date,
      scope: "this",
      patch: { date: data.to.date, startMin: data.to.startMin },
    });
    if (!result.ok) return result;

    // A series occurrence keeps its key, a one-off block gets the new date. In the new slot the occurrence is planned
    // again, so the status is cleared. The error is ignored: the block has already moved and the counter is secondary.
    await supabase.from("block_statuses").upsert(
      {
        block_id: data.blockId,
        user_id: user.id,
        occurrence_date: occurrence.recurring ? data.date : data.to.date,
        status: null,
        reason: null,
        decided_at: null,
        moves,
        moved_at: movedAt,
      },
      ON_OCCURRENCE,
    );

    refreshApp();
    return { ok: true };
  }

  // Moving only the open tasks makes sense only when some are done (0 < d < t)
  const { data: tasks, error: tasksError } = await supabase
    .from("tasks")
    .select("id, done")
    .eq("block_id", data.blockId)
    .eq("occurrence_date", data.date);
  if (tasksError || !tasks) return { ok: false, message: SAVE_ERROR };
  const openIds = tasks.filter((t) => !t.done).map((t) => t.id);
  if (data.newId) {
    const { data: earlier, error: earlierError } = await supabase.from("blocks").select("id").eq("id", data.newId).maybeSingle();
    if (earlierError) return { ok: false, message: SAVE_ERROR };
    if (earlier) return { ok: true, id: earlier.id };
  }
  if (openIds.length === 0 || openIds.length === tasks.length) {
    return { ok: false, message: SAVE_ERROR };
  }
  if (data.to.startMin + occurrence.durationMin > 1440) {
    return { ok: false, message: "Blok nie może przechodzić przez północ." };
  }

  // The new block belongs to the original's project, also one in Trash (after a restore both come back)
  const { data: link, error: linkError } = await supabase
    .from("project_blocks")
    .select("project_id, origin")
    .eq("block_id", data.blockId)
    .maybeSingle();
  if (linkError) return { ok: false, message: SAVE_ERROR };

  const hh = String(Math.floor(data.to.startMin / 60)).padStart(2, "0");
  const mm = String(data.to.startMin % 60).padStart(2, "0");
  const { data: newBlock, error: blockError } = await supabase
    .from("blocks")
    .insert({
      ...(data.newId && { id: data.newId }),
      user_id: user.id,
      title: occurrence.title,
      category_id: occurrence.categoryId,
      note: occurrence.note,
      remind: occurrence.remind,
      duration_min: occurrence.durationMin,
      timezone: block.timezone,
      start_local: `${data.to.date}T${hh}:${mm}:00`,
      recurrence: null,
    })
    .select("id")
    .single();
  if (blockError || !newBlock) return { ok: false, message: SAVE_ERROR };

  // Before the tasks: a project task would link the new block itself as "calendar". A project has one
  // series block, hence "project".
  if (link) {
    const { error: projectError } = await supabase.rpc("set_block_project", {
      p_block: newBlock.id,
      p_project: link.project_id,
      p_origin: link.origin === "series" ? "project" : link.origin,
    });
    if (projectError) {
      await supabase.from("blocks").delete().eq("id", newBlock.id);
      return { ok: false, message: SAVE_ERROR };
    }
  }

  const { error: moveError } = await supabase
    .from("tasks")
    .update({ block_id: newBlock.id, occurrence_date: data.to.date, due_date: data.to.date })
    .in("id", openIds);
  if (moveError) {
    // Without tasks the new block would be an empty copy
    await supabase.from("blocks").delete().eq("id", newBlock.id);
    return { ok: false, message: SAVE_ERROR };
  }

  // The error is ignored: the tasks have already moved and a retry would create a second block
  await supabase.from("block_statuses").upsert(
    {
      block_id: data.blockId,
      user_id: user.id,
      occurrence_date: data.date,
      status: "done",
      reason: null,
      decided_at: now,
      moves,
      moved_at: movedAt,
    },
    ON_OCCURRENCE,
  );

  refreshApp();
  return { ok: true, id: newBlock.id };
}

// Saves the day summary: statuses in one upsert, then the moves one by one. Safe to send again after an error halfway or
// a lost answer, as long as a move of the open tasks has its `newId`.
export async function saveDaySummary(input: {
  items: {
    blockId: string;
    date: IsoDate;
    status: "done" | "missed" | "move";
    reason?: MissReason | null;
    to?: { date: IsoDate; startMin: number };
    scope?: "all" | "rest";
    newId?: string;
  }[];
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const parsed = saveDaySummarySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  }
  const items = parsed.data.items;
  const now = new Date().toISOString();

  // shortcut: statuses without checking that the occurrence has started (the list comes from the blocks to confirm);
  // RLS guards ownership
  const statuses = items
    .filter((p) => p.status !== "move")
    .map((p) => ({
      block_id: p.blockId,
      user_id: user.id,
      occurrence_date: p.date,
      status: p.status as "done" | "missed",
      reason: p.status === "missed" ? (p.reason ?? null) : null,
      decided_at: now,
    }));
  if (statuses.length > 0) {
    const { error } = await supabase.from("block_statuses").upsert(statuses, ON_OCCURRENCE);
    if (error) return { ok: false, message: SAVE_ERROR };
  }

  let savedCount = statuses.length;
  for (const p of items) {
    if (p.status !== "move" || !p.to) continue;
    const result = await moveOccurrence({ blockId: p.blockId, date: p.date, to: p.to, scope: p.scope ?? "all", newId: p.newId });
    if (!result.ok) {
      return { ok: false, message: `Zapisano ${savedCount} z ${items.length}. Spróbuj ponownie.` };
    }
    savedCount++;
  }

  refreshApp();
  return { ok: true };
}

// The occurrence's status and the fate of its open tasks
export async function finishBlock(input: {
  blockId: string;
  date: IsoDate;
  status: "done" | "partial" | "missed";
  rest: { kind: "move"; to: { blockId: string; date: IsoDate } } | { kind: "delete" } | null;
}): Promise<{ ok: true; fallback?: true } | { ok: false; message: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const parsed = finishBlockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const data = parsed.data;

  const loaded = await loadOccurrence(supabase, data.blockId, data.date, { strict: true }).catch(() => "failed" as const);
  if (loaded === "failed") return { ok: false, message: SAVE_ERROR };
  if (!loaded) return { ok: false, message: "Nie znaleziono tego wystąpienia." };

  // The target must be another occurrence of the user's own (RLS hides other people's blocks)
  let target: { blockId: string; date: IsoDate; day: IsoDate } | null = null;
  if (data.rest?.kind === "move") {
    const { to } = data.rest;
    if (to.blockId === data.blockId && to.date === data.date) return { ok: false, message: SAVE_ERROR };
    const targetOccurrence = await loadOccurrence(supabase, to.blockId, to.date, { strict: true }).catch(() => "failed" as const);
    if (targetOccurrence === "failed") return { ok: false, message: SAVE_ERROR };
    if (!targetOccurrence) return { ok: false, message: "Nie znaleziono bloku, do którego mają trafić zadania." };
    target = { blockId: to.blockId, date: to.date, day: targetOccurrence.occurrence.date };
  }

  const { data: openTasks, error: tasksError } = await supabase
    .from("tasks")
    .select("id")
    .eq("block_id", data.blockId)
    .eq("occurrence_date", data.date)
    .eq("done", false)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (tasksError || !openTasks) return { ok: false, message: SAVE_ERROR };
  const openIds = openTasks.map((t) => t.id);

  const { data: before } = await supabase
    .from("block_statuses")
    .select("status, reason, decided_at")
    .eq("block_id", data.blockId)
    .eq("occurrence_date", data.date)
    .maybeSingle();
  // The status goes first: it checks whether the block has started
  const saved = await setBlockStatus({ blockId: data.blockId, date: data.date, status: data.status });
  if (!saved.ok) return saved;

  if (openIds.length > 0 && data.rest) {
    const { error } = target
      ? await supabase
          .from("tasks")
          .update({ block_id: target.blockId, occurrence_date: target.date, due_date: target.day })
          .in("id", openIds)
      : await supabase.from("tasks").delete().in("id", openIds);
    if (error) {
      // Without the tasks the status would not match the choice, so it goes back to the previous one
      await supabase.from("block_statuses").upsert(
        {
          block_id: data.blockId,
          user_id: user.id,
          occurrence_date: data.date,
          status: before?.status ?? null,
          reason: before?.reason ?? null,
          decided_at: before?.decided_at ?? null,
        },
        ON_OCCURRENCE,
      );
      return { ok: false, message: SAVE_ERROR };
    }
    if (target) await moveToEnd(supabase, target.blockId, target.date, openIds);
  }

  refreshApp();
  return { ok: true, ...(saved.fallback ? { fallback: true as const } : {}) };
}

// One-off blocks today from the chosen occurrences (the same times, names, categories and projects, without tasks).
export async function insertFromTemplate(input: {
  items: { blockId: string; date: IsoDate }[];
}): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };

  const { data: profile } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  const timezone = safeTimezone(profile?.timezone);
  const today = todayIso(timezone);

  const { data: links, error: linksError } = await supabase
    .from("project_blocks")
    .select("block_id, project_id, projects!inner(id)")
    .in("block_id", parsed.data.items.map((item) => item.blockId))
    .is("projects.deleted_at", null)
    .in("projects.status", ["wip", "plan"]);
  if (linksError || !links) return { ok: false, message: SAVE_ERROR };

  const rows = [];
  const pins: { block_id: string; user_id: string; project_id: string; origin: string }[] = [];
  for (const item of parsed.data.items) {
    const loaded = await loadOccurrence(supabase, item.blockId, item.date);
    if (!loaded) return { ok: false, message: "Nie znaleziono tego wystąpienia." };
    const o = loaded.occurrence;
    const hh = String(Math.floor(o.startMin / 60)).padStart(2, "0");
    const mm = String(o.startMin % 60).padStart(2, "0");
    // The id is set here so that the project reaches the right block
    const id = crypto.randomUUID();
    const project = links.find((p) => p.block_id === item.blockId);
    if (project) pins.push({ block_id: id, user_id: user.id, project_id: project.project_id, origin: "calendar" });
    rows.push({
      id,
      user_id: user.id,
      title: o.title,
      category_id: o.categoryId,
      note: o.note,
      remind: o.remind,
      duration_min: o.durationMin,
      timezone,
      start_local: `${today}T${hh}:${mm}:00`,
      recurrence: null,
    });
  }

  const { error } = await supabase.from("blocks").insert(rows);
  if (error) return { ok: false, message: SAVE_ERROR };

  if (pins.length > 0) {
    const { error: pinError } = await supabase.from("project_blocks").insert(pins);
    if (pinError) {
      await supabase.from("blocks").delete().in("id", rows.map((row) => row.id));
      return { ok: false, message: SAVE_ERROR };
    }
  }

  refreshApp();
  return { ok: true };
}
