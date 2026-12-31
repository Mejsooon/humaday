// How a save changes the list of workouts before the server answers. The rules of the fields are those of the actions.
import type { RunInput } from "./actions";
import { metKcal, runKcal } from "./kcal";
import { hhmm, minutesFromTime, RUN_KIND_LABEL, type IsoDate, type SportItem } from "./model";
import type { ActivityInput } from "./activity-actions";

const byTime = (a: SportItem, b: SportItem) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.startMin - b.startMin);

// A session takes the place of the template occurrence of its plan day
export function addItem(items: SportItem[], item: SportItem): SportItem[] {
  if (items.some((i) => i.key === item.key)) return items;
  return [...items.filter((i) => i.key !== `t:${item.templateId}:${item.templateDate}`), item].sort(byTime);
}

// Changes the workout under any of the keys, null = it disappears; a list without it stays as it is
export function changeItem(items: SportItem[], keys: string[], update: (item: SportItem) => SportItem | null): SportItem[] {
  if (!items.some((i) => keys.includes(i.key))) return items;
  return items.flatMap((i) => (keys.includes(i.key) ? (update(i) ?? []) : i)).sort(byTime);
}

// durationMin null = without an end
export function schedule(date: IsoDate, startMin: number, durationMin: number | null) {
  const startLocal = `${date}T${hhmm(startMin)}:00`;
  return {
    date,
    startMin,
    ...(durationMin !== null && { durationMin }),
    startLocal,
    endLocal: durationMin === null ? null : new Date(Date.parse(`${startLocal}Z`) + durationMin * 60_000).toISOString().slice(0, 19),
  };
}

// A new workout: a session with an id from the browser
export function newItem(kind: SportItem["kind"], fields: Partial<SportItem> & Pick<SportItem, "date" | "startMin" | "title" | "planned">): SportItem {
  const id = crypto.randomUUID();
  return {
    key: `s:${id}`,
    kind,
    sessionId: id,
    templateId: null,
    durationMin: 60,
    showInCalendar: true,
    startLocal: null,
    endLocal: null,
    distanceKm: null,
    durationS: null,
    kcal: null,
    difficulty: null,
    runKind: null,
    note: null,
    skipReason: null,
    feeling: null,
    ...fields,
  };
}

const minutesOf = (seconds: number) => Math.round(seconds / 60);
// A plan without a given length keeps the length of its block
const blockMin = (item: SportItem | null) => (item?.planned && item.endLocal !== null ? item.durationMin : null);
// A result or a new day clears the missed state
const freshStart = (done: boolean, date: IsoDate, item: SportItem | null) => (done || (item && item.date !== date) ? { skippedAt: null, skipReason: null } : {});

export function runFields(input: RunInput, item: SportItem | null, profileKg: number | null) {
  const done = input.durationS !== null;
  const weightKg = done ? ((item && !item.planned ? item.weightKg : null) ?? profileKg) : null;
  return {
    ...schedule(input.date, minutesFromTime(input.start), input.durationS !== null ? minutesOf(input.durationS) : (input.plannedMin ?? blockMin(item))),
    title: RUN_KIND_LABEL[input.kind],
    planned: !done,
    showInCalendar: input.showInCalendar,
    distanceKm: input.distanceKm,
    durationS: input.durationS,
    kcal: done ? runKcal(input.distanceKm, weightKg) : null,
    weightKg,
    difficulty: input.difficulty,
    runKind: input.kind,
    note: input.note,
    feeling: input.feeling,
    ...freshStart(done, input.date, item),
  };
}

export function activityFields(input: ActivityInput, item: SportItem | null, met: number, profileKg: number | null) {
  const sameKcal = item && !item.planned && item.kcal !== null && item.title === input.kind && item.durationS === input.durationS;
  return {
    ...schedule(input.date, minutesFromTime(input.start), input.durationS !== null ? minutesOf(input.durationS) : blockMin(item)),
    title: input.kind,
    color: input.color,
    planned: !input.done,
    showInCalendar: input.showInCalendar,
    distanceKm: input.hasDistance ? input.distanceKm : null,
    durationS: input.durationS,
    kcal: !input.done ? null : sameKcal ? item.kcal : metKcal(met, input.durationS, profileKg),
    difficulty: input.difficulty,
    note: input.note,
    ...freshStart(input.done, input.date, item),
  };
}
