"use client";

// Saves of workouts: the change shows at once and the save runs in the background
import { toast } from "sonner";

import type { Slot } from "@/features/calendar/slot-model";
import { afterSaves, realId, save, useSaves } from "@/lib/saves";
import { planGymSession, saveRun, type RunInput } from "./actions";
import { saveActivity, type ActivityInput } from "./activity-actions";
import type { SportData } from "./load-sport";
import { hhmm, plPlural, type SkipReason, type SportItem } from "./model";
import { cancelGymLog } from "./gym-actions";
import { deleteItems, duplicateSession, extendRun, markMissed, moveSession, restoreToPlan, type SportTarget } from "./session-actions";
import { activityFields, addItem, changeItem, newItem, runFields, schedule } from "./sport-changes";
import { shortDay, targetOf, type ExtendableRun } from "./week-model";

const SCOPE = "sport";
type Answer = { ok: true; id?: string } | { ok: false; message: string };
// `shown`: the month or day on the screen ("" = all of them). A workout that lands outside of it is not visible, so a
// message says where it is.
type NewOptions = { shown?: string; onSaved?: () => void };
const sayWhere = (title: string, date: string, shown = "elsewhere") => {
  if (!date.startsWith(shown)) toast(`Zapisano „${title}” · ${shortDay(date)}`);
};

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

// Only an occurrence of a template stays without a trace: its template and other days are not touched
export function deleteQuestion(items: SportItem[]) {
  const [item] = items;
  const results = items.some((i) => !i.planned) ? " razem z wynikami" : "";
  if (items.length > 1)
    return { title: `Usunąć ${plPlural(items.length, "trening", "treningi", "treningów")}?`, description: `Znikną na stałe${results}.`, confirmLabel: "Usuń treningi" };
  return {
    title: `Usunąć trening „${item.title}”?`,
    description: item.sessionId ? `Zniknie na stałe${results}.` : `Zniknie z planu na ${shortDay(item.date)}. Szablon i inne dni zostają.`,
    confirmLabel: "Usuń trening",
  };
}

// One workout is deleted in its own queue, several of them wait for the saves of each
export function deleteWorkouts(items: SportItem[]) {
  void save({
    scope: SCOPE,
    key: items.length === 1 ? workoutKey(items[0]) : crypto.randomUUID(),
    deletes: true,
    change: (d: SportData) => ({
      ...d,
      items: items.reduce((list, i) => changeItem(list, [i.key, sessionKey(i)], () => null), d.items),
      // Records do not count its sets any more
      setsHistory: d.setsHistory.filter((s) => !items.some((i) => s.sessionId === realId(workoutKey(i)))),
    }),
    send: async () => {
      if (items.length > 1) await Promise.all(items.map(workoutSaved));
      const targets = items.map(serverTarget);
      return deleteItems({
        sessionIds: targets.flatMap((t) => ("sessionId" in t ? [t.sessionId] : [])),
        occurrences: targets.flatMap((t) => ("sessionId" in t ? [] : [t])),
      });
    },
  });
}

// A plan or a log of the same day could take over the draft that is being deleted, so they wait for it
export const afterDiscard = <R extends Answer>(action: () => Promise<R>) => afterSaves("draft", action);

export function discardDraft(id: string) {
  void save({ scope: SCOPE, key: "draft", creates: true, deletes: true, change: (d: SportData) => (d.draft?.id === id ? { ...d, draft: null } : d), send: () => cancelGymLog(id) });
}

const updated = (item: SportItem, update: (item: SportItem) => SportItem | null) => (d: SportData) => ({
  ...d,
  items: changeItem(d.items, [item.key, sessionKey(item)], update),
});

// The id of the answer may differ: a plan takes over the unfinished log of its template day (splitId)
function addWorkout(item: SportItem, send: (id: string) => Promise<Answer>, { shown, onSaved }: NewOptions) {
  const id = item.sessionId!;
  void save<SportData, Answer>({
    scope: SCOPE,
    key: id,
    splitId: id,
    creates: true,
    change: (d) => ({ ...d, items: addItem(d.items, item) }),
    send: () => afterDiscard(() => send(id)),
    onSaved: onSaved ?? (() => sayWhere(item.title, item.date, shown)),
  });
}

function changeWorkout(item: SportItem, patch: Partial<SportItem>, send: (target: SportTarget) => Promise<Answer>, shown?: string) {
  const key = workoutKey(item);
  void save<SportData, Answer>({
    scope: SCOPE,
    key,
    // An occurrence becomes a session, and its later changes belong to the same queue
    splitId: item.sessionId ? undefined : key,
    change: updated(item, (i) => ({ ...i, ...patch })),
    send: () => afterDiscard(() => send(serverTarget(item))),
    onSaved: () => {
      if (patch.date && patch.date !== item.date) sayWhere(patch.title ?? item.title, patch.date, shown);
    },
  });
}

export function addRun(input: RunInput, weightKg: number | null, options: NewOptions = {}) {
  addWorkout(newItem("run", runFields(input, null, weightKg)), (id) => saveRun(input, id), options);
}

export function addActivity(input: ActivityInput, met: number, weightKg: number | null, options: NewOptions = {}) {
  addWorkout(newItem("other", activityFields(input, null, met, weightKg)), (id) => saveActivity(input, id), options);
}

type GymPlan = Parameters<typeof planGymSession>[0];
export function addGymPlan(input: GymPlan, template: { id: string; name: string } | null, startMin: number, durationMin: number, options: NewOptions = {}) {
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

export function changeRun(item: SportItem, input: RunInput, weightKg: number | null, shown: string) {
  changeWorkout(item, runFields(input, item, weightKg), (target) => saveRun({ ...input, id: idOf(target) }), shown);
}

export function changeActivity(item: SportItem, input: ActivityInput, met: number, weightKg: number | null, shown: string) {
  changeWorkout(item, activityFields(input, item, met, weightKg), (target) => saveActivity({ ...input, id: idOf(target) }), shown);
}

// `template`: the picked one when it changed
export function changeGymPlan(
  item: SportItem,
  input: GymPlan,
  template: { id: string | null; name: string } | undefined,
  startMin: number,
  durationMin: number,
  shown: string,
) {
  const newId = crypto.randomUUID();
  changeWorkout(
    item,
    {
      ...schedule(input.date, startMin, durationMin),
      skippedAt: null,
      skipReason: null,
      ...(template && { title: template.name, templateId: template.id, templateDate: template.id && input.date }),
    },
    (target) => planGymSession({ ...input, sessionId: idOf(target) }, newId),
    shown,
  );
}

export function missWorkout(item: SportItem, skipReason: SkipReason | null) {
  changeWorkout(item, { skippedAt: new Date().toISOString(), skipReason }, (target) => markMissed(target, skipReason));
}

export function moveWorkout(item: SportItem, to: Slot, shown: string) {
  // Only a session may have no end; an occurrence gets the estimated one
  const durationMin = item.sessionId && item.endLocal === null ? null : item.durationMin;
  changeWorkout(
    item,
    { ...schedule(to.date, to.startMin, durationMin), skippedAt: null, skipReason: null },
    (target) => moveSession(target, to.date, hhmm(to.startMin)),
    shown,
  );
}

export function restoreWorkout(item: SportItem) {
  changeWorkout(item, { skippedAt: null, skipReason: null }, (target) => restoreToPlan(idOf(target) ?? ""));
}

// The block grows in proportion to the distance, as in extendRun
export function extendWorkout(item: ExtendableRun, km: number) {
  const durationMin = item.endLocal !== null && item.distanceKm ? Math.max(1, Math.round((item.durationMin * km) / item.distanceKm)) : null;
  changeWorkout(item, { distanceKm: km, ...(durationMin !== null && schedule(item.date, item.startMin, durationMin)) }, (target) => extendRun(idOf(target) ?? "", km));
}

// A copy without results and the note; it does not take a plan day of the template
export function copyWorkout(item: SportItem, to: Slot, shown?: string) {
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
    { shown },
  );
}
