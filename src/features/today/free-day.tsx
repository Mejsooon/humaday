"use client";

// The mode banners above "Przebieg dnia": evening and free day. The free day saves its changes itself and shows toasts
// with "Cofnij".
import { useState } from "react";
import { toast } from "sonner";

import type { IsoDate } from "@/components/controls/calendar-math";
import { LandscapeStrip } from "@/components/brand/landscape-strip";
import { Button } from "@/components/ui/button";
import { changeOccurrence, createBlock } from "@/features/calendar/actions";
import { addBlock } from "@/features/calendar/block-change";
import { saveBlock } from "@/features/calendar/block-saves";
import type { CategoryRow } from "@/features/calendar/load-calendar";
import type { Checks, Habit } from "@/features/habits/model";
import { formatClockTime } from "@/lib/time/timezones";
import { cn } from "@/lib/utils";
import { pendingLabel } from "./model";
import { todaySuggestions } from "./slots-model";
import type { TodayBlock } from "./status-model";
import { TemplateDialog } from "./template-dialog";
import { PASTEL } from "./today-stats";
import type { templateBlocks } from "./flow-model";

const BANNER = "mx-7 mt-1 mb-4 overflow-hidden rounded-lg border p-5";
const STRIP = "-mx-5 -mt-5 mb-5";
const BTN = "px-4";

export function EveningBanner({
  clock,
  pending,
  meals,
  tomorrow,
  onSummary,
}: {
  clock: string;
  pending: number;
  meals: number;
  tomorrow: { time: string; title: string } | null;
  onSummary: () => void;
}) {
  const settled = pending + meals === 0;
  const label = pendingLabel(pending, meals);
  const pendingText = `${label[0].toLocaleUpperCase("pl")}${label.slice(1)}. Zajmie to minutę.`;
  return (
    <div
      className={cn(
        BANNER,
        settled ? "border-[rgba(63,115,80,.3)] bg-[rgba(63,115,80,.06)]" : "border-[rgba(208,104,42,.3)] bg-[rgba(208,104,42,.05)]",
      )}
    >
      {settled && <LandscapeStrip time="night" className={STRIP} />}
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className={cn("kk-12", settled ? "text-[#2f5239]" : "text-[#b45309]")}>Koniec dnia · {clock}</span>
          <b className="text-base font-semibold tracking-[-.01em]">{settled ? "Dzień podsumowany" : "Czas na podsumowanie"}</b>
          <p className="m-0 text-[13.5px] text-[#52525b]">
            {settled ? `Dobranoc.${tomorrow ? ` Jutro o ${tomorrow.time}: ${tomorrow.title}.` : ""}` : pendingText}
          </p>
        </div>
        {!settled && (
          <Button className={cn(BTN, "shadow-none")} onClick={onSummary}>
            Podsumuj dzień
          </Button>
        )}
      </div>
    </div>
  );
}

export function FreeDayBanner({
  today,
  nowMin,
  clock,
  blocks,
  habits,
  checks,
  weekStart,
  categories,
  templates,
  weekdayName,
  onAdd,
  onMove,
}: {
  today: IsoDate;
  nowMin: number;
  clock: "24" | "12";
  blocks: TodayBlock[];
  habits: Habit[];
  checks: Checks;
  weekStart: "mon" | "sun";
  categories: CategoryRow[];
  templates: ReturnType<typeof templateBlocks>;
  weekdayName: string;
  onAdd: () => void;
  onMove: (b: TodayBlock, to: { date: IsoDate; startMin: number }, text: string) => void;
}) {
  const [suggestions] = useState(() =>
    todaySuggestions({ blocks, habits, checks, weekStart, today, nowMin }).map((s) => ({
      s,
      b: blocks.find((b) => b.key === s.key) ?? null,
    })),
  );
  const [templateOpen, setTemplateOpen] = useState(false);

  const time = (min: number) => formatClockTime(Math.floor(min / 60) % 24, min % 60, clock);
  const minutesLeft = Math.max(0, 1380 - nowMin);
  const timeLeft = `${Math.floor(minutesLeft / 60) ? `${Math.floor(minutesLeft / 60)} h ` : ""}${minutesLeft % 60} min`;
  const colorOf = (categoryId: string | null, isHabit: boolean) => {
    if (isHabit) return "#3f7350";
    const category = categories.find((c) => c.id === categoryId);
    return category ? (PASTEL[category.color.toLowerCase()] ?? "#c4c4cc") : "#c4c4cc";
  };

  // The banner disappears with the first block, so the undo is only in the toast
  function moveToToday({ s, b }: (typeof suggestions)[number]) {
    const text = `„${s.title}” na dziś, ${time(s.startMin)}–${time(s.startMin + s.durationMin)}`;
    if (s.block && b) return onMove(b, { date: today, startMin: s.startMin }, text);
    const id = crypto.randomUUID();
    const fields = { id, title: s.title, categoryId: null, date: today, startMin: s.startMin, durationMin: s.durationMin, recurrence: null, note: "", remind: true };
    const undo = () =>
      void saveBlock({
        blockId: id,
        change: (d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== id) }),
        send: () => changeOccurrence({ blockId: id, date: today, scope: "all", delete: true, discard: true, currentDay: true }),
      });
    void saveBlock({
      blockId: id,
      creates: true,
      change: addBlock(id, fields),
      send: () => createBlock(fields),
      onSaved: () => toast(text, { duration: 6000, action: { label: "Cofnij", onClick: undo } }),
    });
  }

  return (
    <div className={cn(BANNER, "border-black/[.07] bg-black/[.02]")}>
      <LandscapeStrip time="day" className={STRIP} />
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="kk-12">Dziś bez bloków · {time(nowMin)}</span>
          <b className="text-base font-semibold tracking-[-.01em]">Wolny dzień</b>
          <p className="m-0 text-[13.5px] text-[#52525b]">
            {minutesLeft > 0
              ? `Nic nie zaplanowane. Odpocznij albo wstaw coś w wolny czas — od teraz do 23:00 masz ${timeLeft}.`
              : "Nic nie zaplanowane. Odpocznij."}
          </p>
        </div>
        <div className="flex flex-none gap-2">
          <Button className={cn(BTN, "shadow-none")} onClick={onAdd}>
            Dodaj blok
          </Button>
          <Button variant="outline" className={BTN} disabled={templates.length === 0} onClick={() => setTemplateOpen(true)}>
            Z szablonu dnia
          </Button>
        </div>
      </div>
      {suggestions.length > 0 && (
        <>
          <span className="kk-12 mt-5 mb-2 block">Podpowiedzi na dziś</span>
          <ul className="m-0 flex list-none flex-col border-t border-black/[.07] p-0">
            {suggestions.map((p) => (
                <li
                  key={p.s.key}
                  className="grid min-h-[60px] grid-cols-[8px_minmax(0,180px)_minmax(0,1fr)_auto] items-center gap-3 border-b border-black/[.07] text-sm last:border-b-0"
                >
                  <i aria-hidden="true" className="size-2 rounded-[3px]" style={{ background: colorOf(p.s.categoryId, p.s.habitId !== null) }} />
                  <b className="truncate font-medium">{p.s.title}</b>
                  <span className="font-mono text-xs text-muted-foreground">{p.s.meta}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => moveToToday(p)}
                  >
                    Na dziś
                  </Button>
                </li>
            ))}
          </ul>
        </>
      )}
      {templateOpen && (
        <TemplateDialog
          items={templates}
          categories={categories}
          clock={clock}
          today={today}
          weekdayName={weekdayName}
          onClose={() => setTemplateOpen(false)}
        />
      )}
    </div>
  );
}
