"use client";

// Saves of workouts: the change shows at once and the save runs in the background
import { toast } from "sonner";

import type { Slot } from "@/features/calendar/slot-model";
import type { ActionResult } from "@/lib/action-result";
import { afterSaves, realId, save, savedToast, useSaves } from "@/lib/saves";
import { planGymSession, saveRun, type RunInput } from "./actions";
import { saveActivity, type ActivityInput } from "./activity-actions";
import type { SportData } from "./load-sport";
import { hhmm, type SessionBefore, type SkipReason, type SportItem } from "./model";
import { deleteItems, duplicateSession, extendRun, markMissed, moveSession, restoreToPlan, undoSession, type SportTarget } from "./session-actions";
import { activityFields, addItem, changeItem, newItem, runFields, schedule } from "./sport-changes";
import { targetOf, type ExtendableRun } from "./week-model";

const SCOPE = "sport";
type Answer = { ok: true; id?: string; before?: SessionBefore } | { ok: false; message: string };
// Deferred deletions of the screen: they are sent before the save
type Flush = (() => Promise<unknown>) | undefined;
type NewOptions = { text: string; flush?: Flush; onSaved?: () => void };

export const useSportSaves = (server: SportData): SportData => useSaves(SCOPE, server, server);

export const workoutKey = (i: SportItem) => i.sessionId ?? i.key;
// The key it gets with the next data of the server
export const sessionKey = (i: SportItem) => `s:${realId(workoutKey(i))}`;
// Waits until the workout is on the server; its id there
export const workoutSaved = (i: SportItem) => afterSaves(workoutKey(i), async (id) => ({ ok: true as const, id }));

// What the server knows the workout by: a changed occurrence has become a session, also before the screen gets fresh data
const serverTarget = (i: SportItem): SportTarget => {
  const id = realId(workoutKey(i));
  return id === i.key ? targetOf(i) : { sessionId: id };
};

export async function deleteWorkouts(items: SportItem[]): Promise<ActionResult> {
  await Promise.all(items.map(workoutSaved));
  const targets = items.map(serverTarget);
  return deleteItems({
    sessionIds: targets.flatMap((t) => ("sessionId" in t ? [t.sessionId] : [])),
    occurrences: targets.flatMap((t) => ("sessionId" in t ? [] : [t])),
  });
}


const updated = (item: SportItem, update: (item: SportItem) => SportItem | null) => (d: SportData) => ({
  ...d,
  items: changeItem(d.items, [item.key, sessionKey(item)], update),
});

// The id of the answer may differ: a plan takes over the unfinished log of its template day (splitId)
// Only the newest change of a workout can be undone: an older "Cofnij" would overwrite it
const newestToast = new Map<string, string>();
let toasts = 0;
function nextToast(key: string) {
  const previous = newestToast.get(key);
  if (previous) toast.dismiss(previous);
  const toastId = `workout-${++toasts}`;
  newestToast.set(key, toastId);
  return toastId;
}

function addWorkout(item: SportItem, send: (id: string) => Promise<Answer>, { text, flush, onSaved }: NewOptions) {
  const id = item.sessionId!;
  const toastId = nextToast(id);
  const flushed = flush?.();
  void save<SportData, Answer>({
    scope: SCOPE,
    key: id,
    splitId: id,
    creates: true,
    change: (d) => ({ ...d, items: addItem(d.items, item) }),
    send: async () => {
      await flushed;
      return send(id);
    },
    onSaved: ({ id: savedId, before }) => {
      if (savedId && newestToast.get(id) === toastId) newestToast.set(savedId, toastId);
      if (onSaved) return onSaved();
      const undo = () =>
        save({
          scope: SCOPE,
          key: id,
          change: updated(item, () => null),
          send: (saved) => (item.planned ? undoSession(saved, before ?? null) : deleteItems({ sessionIds: [saved], occurrences: [] })),
        });
      // A gym plan without `before` took over a log that was there
      const canUndo = newestToast.get(id) === toastId && (item.kind !== "gym" || before !== undefined);
      savedToast(text, canUndo ? undo : undefined, toastId);
    },
  });
}

// The state before the change as the screen had it: after a repeated save the server would give the changed one. An
// occurrence had no session, unless the plan took over an unfinished log.
function stateBefore(item: SportItem, patch: Partial<SportItem>, before: SessionBefore = null): SessionBefore {
  if (!item.sessionId) return before?.draft ? before : null;
  return {
    startLocal: item.startLocal ?? `${item.date}T${hhmm(item.startMin)}:00`,
    endLocal: item.endLocal,
    showInCalendar: item.showInCalendar,
    skippedAt: item.skippedAt ?? null,
    skipReason: item.skipReason,
    ...("distanceKm" in patch && { distanceKm: item.distanceKm }),
  };
}

type ChangeOptions = {
  patch: Partial<SportItem>;
  send: (target: SportTarget) => Promise<Answer>;
  text: string;
  flush?: Flush;
  // null = cannot be undone; without it the schedule goes back
  undo?: (() => Promise<ActionResult>) | null;
};
function changeWorkout(item: SportItem, { patch, send, text, flush, undo }: ChangeOptions) {
  const key = workoutKey(item);
  const occurrence = item.sessionId ? undefined : key;
  const toastId = nextToast(key);
  const flushed = flush?.();
  void save<SportData, Answer>({
    scope: SCOPE,
    key,
    // An occurrence becomes a session, and its later changes belong to the same queue
    splitId: occurrence,
    change: updated(item, (i) => ({ ...i, ...patch })),
    send: async () => {
      await flushed;
      return send(serverTarget(item));
    },
    onSaved: ({ id, before }) => {
      const isNewest = newestToast.get(key) === toastId;
      // The same workout under the id it has just got
      if (id && isNewest) newestToast.set(id, toastId);
      savedToast(
        text,
        undo === null || !isNewest
          ? undefined
          : () =>
              save({
                scope: SCOPE,
                key,
                splitId: occurrence,
                change: updated(item, () => item),
                send: async () => {
                  const result = await (undo ? undo() : undoSession(id ?? realId(key), stateBefore(item, patch, before)));
                  // The session is gone, so the occurrence is known by its day again
                  return result.ok && occurrence ? { ...result, id: occurrence } : result;
                },
              }),
        toastId,
      );
    },
  });
}

// A run or another sport goes back to the plan `item`, and then gets the exact schedule and skip from before the change
async function backToPlan(item: SportItem): Promise<ActionResult> {
  const id = realId(workoutKey(item));
  const shared = { id, date: item.date, start: hhmm(item.startMin), distanceKm: item.distanceKm, difficulty: item.difficulty, note: item.note ?? "", showInCalendar: item.showInCalendar };
  const blockMin = item.endLocal !== null ? item.durationMin : null;
  const result =
    item.kind === "run"
      ? await saveRun({ ...shared, kind: item.runKind ?? "easy", durationS: null, plannedMin: blockMin, feeling: item.feeling })
      : await saveActivity({ ...shared, kind: item.title, color: item.color!, hasDistance: item.distanceKm !== null, done: false, durationS: item.durationS });
  return result.ok ? undoSession(id, stateBefore(item, {})) : result;
}

export function addRun(input: RunInput, weightKg: number | null, options: NewOptions) {
  addWorkout(newItem("run", runFields(input, null, weightKg)), (id) => saveRun(input, id), options);
}

export function addActivity(input: ActivityInput, met: number, weightKg: number | null, options: NewOptions) {
  addWorkout(newItem("other", activityFields(input, null, met, weightKg)), (id) => saveActivity(input, id), options);
}

type GymPlan = Parameters<typeof planGymSession>[0];
export function addGymPlan(input: GymPlan, template: { id: string; name: string } | null, startMin: number, durationMin: number, options: NewOptions) {
  const item = newItem("gym", {
    ...schedule(input.date, startMin, durationMin),
    title: template?.name ?? "Trening siłowy",
    planned: true,
    templateId: template?.id ?? null,
    templateDate: template && input.date,
  });
  addWorkout(item, (id) => planGymSession(input, id), options);
}

const idOf = (target: SportTarget) => ("sessionId" in target ? target.sessionId : undefined);

// An edited result has no undo: the save has overwritten the previous values
export function changeRun(item: SportItem, input: RunInput, weightKg: number | null, options: { text: string; flush?: Flush; undoable: boolean }) {
  changeWorkout(item, {
    ...options,
    patch: runFields(input, item, weightKg),
    send: (target) => saveRun({ ...input, id: idOf(target) }),
    undo: options.undoable ? () => backToPlan(item) : null,
  });
}

export function changeActivity(item: SportItem, input: ActivityInput, met: number, weightKg: number | null, options: { text: string; flush?: Flush; undoable: boolean }) {
  changeWorkout(item, {
    ...options,
    patch: activityFields(input, item, met, weightKg),
    send: (target) => saveActivity({ ...input, id: idOf(target) }),
    undo: options.undoable ? () => backToPlan(item) : null,
  });
}

// `template`: the picked one when it changed. That cannot be undone safely: it replaced the exercises and the plan day.
export function changeGymPlan(
  item: SportItem,
  input: GymPlan,
  template: { id: string | null; name: string } | undefined,
  startMin: number,
  durationMin: number,
  options: { text: string; flush?: Flush },
) {
  const newId = crypto.randomUUID();
  changeWorkout(item, {
    ...options,
    patch: {
      ...schedule(input.date, startMin, durationMin),
      skippedAt: null,
      skipReason: null,
      ...(template && { title: template.name, templateId: template.id, templateDate: template.id && input.date }),
    },
    send: (target) => planGymSession({ ...input, sessionId: idOf(target) }, newId),
    ...(template && { undo: null }),
  });
}

export function missWorkout(item: SportItem, skipReason: SkipReason | null, text: string, flush?: Flush) {
  changeWorkout(item, { text, flush, patch: { skippedAt: new Date().toISOString(), skipReason }, send: (target) => markMissed(target, skipReason) });
}

export function moveWorkout(item: SportItem, to: Slot, text: string, flush?: Flush) {
  // Only a session may have no end; an occurrence gets the estimated one
  const durationMin = item.sessionId && item.endLocal === null ? null : item.durationMin;
  changeWorkout(item, {
    text,
    flush,
    patch: { ...schedule(to.date, to.startMin, durationMin), skippedAt: null, skipReason: null },
    send: (target) => moveSession(target, to.date, hhmm(to.startMin)),
  });
}

export function restoreWorkout(item: SportItem, text: string, flush?: Flush) {
  changeWorkout(item, { text, flush, patch: { skippedAt: null, skipReason: null }, send: (target) => restoreToPlan(idOf(target) ?? "") });
}

// The block grows in proportion to the distance, as in extendRun
export function extendWorkout(item: ExtendableRun, km: number, text: string, flush?: Flush) {
  const durationMin = item.endLocal !== null && item.distanceKm ? Math.max(1, Math.round((item.durationMin * km) / item.distanceKm)) : null;
  changeWorkout(item, {
    text,
    flush,
    patch: { distanceKm: km, ...(durationMin !== null && schedule(item.date, item.startMin, durationMin)) },
    send: (target) => extendRun(idOf(target) ?? "", km),
  });
}

// A copy without results and the note; it does not take a plan day of the template
export function copyWorkout(item: SportItem, to: Slot, text: string, flush?: Flush) {
  const copy = newItem(item.kind, {
    ...schedule(to.date, to.startMin, item.durationMin),
    title: item.title,
    planned: true,
    templateId: item.templateId,
    color: item.color,
    runKind: item.runKind,
    distanceKm: item.distanceKm,
    showInCalendar: item.showInCalendar,
  });
  addWorkout(
    copy,
    (newId) => afterSaves(workoutKey(item), () => duplicateSession(serverTarget(item), to.date, hhmm(to.startMin), newId)),
    { text, flush },
  );
}
