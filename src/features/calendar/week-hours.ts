// Hours in blocks of one week, category × day: the table under the week grid. It counts what the grid shows, without
// trip entries.
import type { IsoDate } from "@/components/controls/calendar-math";
import { sportStatus, type SportItem } from "@/features/sport/model";
import type { TodayBlock } from "@/features/today/status-model";
import type { CategoryRow } from "./load-calendar";
import { UNCATEGORIZED_COLOR } from "./pl";
import { addDays, weekdayOf } from "./view-range";

const TABLE_DAYS = ["pn", "wt", "śr", "cz", "pt", "sb", "nd"];
const SPORT = { key: "sport", name: "Sport", color: "#c2410c" };

export type WeekCell = { done: number; plan: number };
export type WeekHours = {
  days: { day: IsoDate; label: string; state: "past" | "today" | "plan" }[];
  rows: { key: string; name: string; color: string; cells: WeekCell[]; sum: WeekCell }[];
  total: { cells: WeekCell[]; sum: WeekCell };
};

// 35.25 → "35,25"
export const hoursText = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

// plan = everything on the day, done = done and partial (a partial block counts whole). Unconfirmed blocks are not done.
// Workouts have no category, so they join the user's "Sport" category when there is one.
export function weekHours({
  blocks,
  workouts,
  categories,
  from,
  today,
  nowMin,
}: {
  blocks: TodayBlock[];
  workouts: SportItem[];
  categories: CategoryRow[];
  from: IsoDate;
  today: IsoDate;
  nowMin: number;
}): WeekHours {
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const known = new Map(categories.map((c) => [c.id, c]));
  const sportKey = categories.find((c) => c.name.toLowerCase() === "sport")?.id ?? SPORT.key;
  const emptyCells = () => days.map(() => ({ done: 0, plan: 0 }));
  const cellsByKey = new Map<string, WeekCell[]>();
  const add = (key: string, day: IsoDate, minutes: number, done: boolean) => {
    const i = days.indexOf(day);
    if (i < 0) return;
    const cells = cellsByKey.get(key) ?? emptyCells();
    cells[i].plan += minutes / 60;
    if (done) cells[i].done += minutes / 60;
    cellsByKey.set(key, cells);
  };
  for (const b of blocks) {
    add(b.categoryId && known.has(b.categoryId) ? b.categoryId : "none", b.day, b.durationMin, b.status === "done" || b.status === "partial");
  }
  for (const w of workouts) add(sportKey, w.date, w.durationMin, sportStatus(w, { today, nowMin }) === "done");

  const sumCells = (cells: WeekCell[]) => cells.reduce((s, c) => ({ done: s.done + c.done, plan: s.plan + c.plan }), { done: 0, plan: 0 });
  const rows = [...cellsByKey.entries()]
    .map(([key, cells]) => {
      const { name, color } = known.get(key) ?? (key === SPORT.key ? SPORT : { name: "Bez kategorii", color: UNCATEGORIZED_COLOR });
      return { key, name, color, cells, sum: sumCells(cells) };
    })
    .sort((a, b) => b.sum.plan - a.sum.plan);
  const totalCells = days.map((_, i) => sumCells(rows.map((r) => r.cells[i])));
  return {
    days: days.map((day) => ({
      day,
      label: `${TABLE_DAYS[weekdayOf(day) - 1]} ${Number(day.slice(8))}`,
      state: day < today ? "past" : day === today ? "today" : "plan",
    })),
    rows,
    total: { cells: totalCells, sum: sumCells(totalCells) },
  };
}
