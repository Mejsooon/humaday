"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Moon, Plus } from "lucide-react";
import { toast } from "sonner";

import type { IsoDate } from "@/components/controls/calendar-math";
import { KpiRow } from "@/components/kpi-row";
import { PageHeading } from "@/components/page-heading";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { HealthClosed, useHealthConsent } from "@/features/health/health-gate";
import { useSportClock } from "@/features/sport/use-sport-clock";
import { shortDay } from "@/features/sport/week-model";
import { formatClockTime } from "@/lib/time/timezones";
import { cn } from "@/lib/utils";
import { DeleteHabitDialog } from "./delete-habit-dialog";
import { dayState } from "./habit-day-toggle";
import { HabitDialog } from "./habit-dialog";
import { HabitHeatmap } from "./habit-heatmap";
import { archiveHabit, pinHabit, removeHabit, saveReminder } from "./habit-saves";
import { HabitsDayAxis } from "./habits-day-axis";
import { HabitsEmpty } from "./habits-empty";
import { type HabitPreset, READING } from "./presets";
import { HabitsTable } from "./habits-table";
import { sleepInsight } from "./insight";
import { InsightPanel } from "./insight-panel";
import type { HabitsPageData } from "./load-habits";
import { archivedSince, isMinutes, linkOn, totalChecks, type Habit } from "./model";
import { dayAxis, dueToday, habitReadouts } from "./overview-model";
import { eveningReminder, nightLog, nightToLog, type HabitRange } from "./sleep";
import { SleepDialog } from "./sleep-dialog";
import { SleepPanel } from "./sleep-panel";
import { archivedChoices } from "./text";
import { useHabitsStore, type DayValue } from "./use-habits-store";
import { trainingInsight, type Training } from "./training-insight";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";

export function HabitsView({
  data: server,
  initialTab,
  openOnLoad,
  trainings,
}: {
  data: HabitsPageData;
  // Runs and gym sessions of the last 30 days, for "Trening a sen"
  trainings: Training[];
  // The web shows everything at once, so the address only keeps this parameter
  initialTab: "sen" | null;
  // From the address: a new habit, the ready reading preset (from Learn) or a sleep entry
  openOnLoad: "nawyk" | "czytanie" | "sen" | null;
}) {
  const { data, checks, progress, save } = useHabitsStore(server);
  const { today, weekStart, clock } = data;
  const health = useHealthConsent();
  const bedtime = data.sleepBedtime ?? "23:00";
  // After midnight the clock refreshes the page data, so today always comes from the server
  const { nowMin } = useSportClock({ today, nowMin: data.nowMin, timezone: data.timezone });
  const [range, setRange] = useState<HabitRange>(14);
  // The day changed by the user ("habit|date"); its checkbox and square bounce once
  const [bounceId, setBounceId] = useState<string | null>(null);
  const table = useRef<HTMLDivElement>(null);

  const { habits } = data;
  // Archived habits leave the lists, but their history stays in the heatmap
  const active = habits.filter((h) => archivedSince(h, today) === null);
  const archivedCount = habits.length - active.length;
  const shownOnToday = active.filter((h) => h.showOnToday).length;
  const isEmpty = habits.length === 0 && data.sleepLogs.length === 0;

  const [dialog, setDialog] = useState<
    { kind: "habit"; habit?: Habit; preset?: HabitPreset } | { kind: "delete"; habit: Habit } | { kind: "sleep"; date: IsoDate } | null
  >(null);
  const { push, replace } = useRouter();

  const onNewHabit = useCallback((preset?: HabitPreset) => setDialog({ kind: "habit", preset }), [setDialog]);
  const onNight = useCallback((date: IsoDate) => setDialog({ kind: "sleep", date }), [setDialog]);
  const newNight = nightToLog(data.sleepLogs, today);

  // Open the dialog (also in a running view), then clear the address, so that neither a refresh nor going back opens it
  // again; the other parameter (tab) stays.
  useEffect(() => {
    if (!openOnLoad) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opening the dialog reacts to an address parameter
    if (openOnLoad === "sen" && health) onNight(newNight);
    else if (openOnLoad !== "sen") onNewHabit(openOnLoad === "czytanie" ? READING : undefined);
    replace(initialTab ? `/nawyki?tab=${initialTab}` : "/nawyki");
  }, [openOnLoad, health, initialTab, newNight, onNewHabit, onNight, replace]);
  const focusTable = () => window.setTimeout(() => table.current?.focus({ preventScroll: true }));
  const closeDialog = (open: boolean) => {
    if (open) return;
    setDialog(null);
    // A dialog opened from a row menu has nowhere to return the focus, because the menu item is already gone
    if (dialog?.kind !== "sleep" && dialog?.habit) focusTable();
  };

  function changeDay(h: Habit, date: IsoDate, value: DayValue) {
    const before = dayState(h, checks, progress, date, today);
    // A checked day may have more minutes than the goal, so entering the goal is a change too
    if (before.done === value.done && before.qty === value.qty && !(value.done && isMinutes(h.goalUnit ?? null))) return;
    const id = `${h.id}|${date}`;
    setBounceId(id);
    // Going back to the previous state is not a check, so it does not bounce
    void save(h.id, date, value).then((saved) => !saved && setBounceId((previous) => (previous === id ? null : previous)));
  }

  const remindAt = eveningReminder(bedtime);
  function remind(h: Habit) {
    const time = formatClockTime(Number(remindAt.slice(0, 2)), Number(remindAt.slice(3)), clock);
    saveReminder(h, remindAt, () => {
      if (data.habitPushOn) return toast(`Przypomnienie o ${time}: „${h.name}”`);
      toast(`Zapisano na ${time}, ale powiadomienia o nawykach są wyłączone.`, {
        action: { label: "Ustawienia", onClick: () => push("/ustawienia/powiadomienia") },
      });
    });
  }

  const lastNight = nightLog(data.sleepLogs, today);
  const axis = dayAxis({ habits: active, checks, sleep: lastNight, bedtime, today, nowMin, weekStart });
  const readouts = habitReadouts({
    habits,
    checks,
    sleepLogs: data.sleepLogs,
    today,
    nowMin,
    weekStart,
    clock,
    range,
    goalMin: data.sleepGoalMin,
  });
  const insight = sleepInsight(habits, checks, data.sleepLogs, today);
  const training = trainingInsight(trainings, data.sleepLogs, today);

  return (
    <>
      <div data-testid="web-habits" className="flex min-w-0 flex-col">
        <ModuleHeader
          ask
          title="Nawyki i sen"
          webAction={
            <>
              <Button asChild variant="ghost" className="gap-0">
                <Link href="/nawyki/archiwum">
                  Archiwum
                  <span className="ml-3 grid h-5 min-w-5 place-items-center rounded-md bg-[#f4f4f5] px-1.5 font-mono text-xs text-[#52525b]">
                    {archivedCount}
                  </span>
                </Link>
              </Button>
              {health && (
                <Button
                  variant="outline"
                  className="gap-1.5 border-black/10 bg-white hover:bg-[#f6f6f6] hover:text-foreground has-[>svg]:px-4"
                  onClick={() => onNight(newNight)}
                >
                  <Moon aria-hidden="true" className="size-[15px]" />
                  Wpis snu
                </Button>
              )}
              <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={() => onNewHabit()}>
                <Plus aria-hidden="true" className="size-[15px]" />
                Dodaj nawyk
              </Button>
            </>
          }
        />

        <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
          <PageHeading
            label={`01 · Nawyki i sen · ${shortDay(today)} · teraz ${formatClockTime(Math.floor(nowMin / 60), nowMin % 60, clock)}`}
            title="Nawyki"
            after="i sen"
            spaceBelow
          >
            {health && (
              <InsightPanel
                insight={insight}
                training={training}
                goalMin={data.sleepGoalMin}
                remindAt={remindAt}
                clock={clock}
                pending={insight.state === "ready" && dueToday(insight.habit, checks, today, weekStart) && !checks.get(insight.habit.id)?.has(today)}
                onRemind={remind}
              />
            )}
          </PageHeading>

          {isEmpty ? (
            <HabitsEmpty goalMin={data.sleepGoalMin} clock={clock} onNewHabit={onNewHabit} onNewSleep={() => onNight(newNight)} />
          ) : (
            <>
              <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
                <KpiRow label="Odczyt nawyków i snu" items={health ? readouts : readouts.filter((r) => r.name !== "Średni sen")} />
              </div>
              <div className={cn("[animation-delay:80ms]", ENTRANCE)}>
                <HabitsDayAxis
                  axis={axis}
                  checks={checks}
                  progress={progress}
                  sleep={lastNight}
                  bedtime={bedtime}
                  today={today}
                  nowMin={nowMin}
                  clock={clock}
                  onChange={(h, v) => changeDay(h, today, v)}
                />
              </div>
              <div ref={table} tabIndex={-1} className={cn("outline-none [animation-delay:120ms]", ENTRANCE)}>
                <HabitsTable
                  habits={active}
                  checks={checks}
                  progress={progress}
                  series={data.series}
                  today={today}
                  weekStart={weekStart}
                  clock={clock}
                  pop={bounceId}
                  onPopEnd={() => setBounceId(null)}
                  onChange={(h, date, v) => {
                    changeDay(h, date, v);
                    // A checked row leaves the left tab together with the focus
                    window.setTimeout(() => document.activeElement === document.body && table.current?.focus({ preventScroll: true }));
                  }}
                  onNew={() => onNewHabit()}
                  onEdit={(habit) => setDialog({ kind: "habit", habit })}
                  onArchive={(h) => {
                    archiveHabit(h.id, today);
                    // The menu button disappears together with the row
                    table.current?.focus({ preventScroll: true });
                  }}
                  onDelete={(habit) => setDialog({ kind: "delete", habit })}
                  onPin={pinHabit}
                />
              </div>
              <div className={cn("[animation-delay:160ms]", ENTRANCE)}>
                {health ? <SleepPanel logs={data.sleepLogs} today={today} range={range} goalMin={data.sleepGoalMin} bedtime={bedtime} clock={clock} onRange={setRange} onNight={onNight} /> : (
                  <div className="rounded-[12px] border border-black/[.07] bg-white shadow-xs">
                    <HealthClosed part="Sen" />
                  </div>
                )}
              </div>
              <div className={cn("[animation-delay:200ms]", ENTRANCE)}>
                <HabitHeatmap habits={habits} checks={checks} today={today} weekStart={weekStart} />
              </div>
            </>
          )}
        </div>
      </div>

      {dialog?.kind === "habit" && (
        <HabitDialog
          open
          onOpenChange={closeDialog}
          habit={dialog.habit}
          preset={dialog.preset}
          weekStart={weekStart}
          clock={clock}
          today={today}
          series={data.series}
          archived={dialog.habit ? [] : archivedChoices(habits, checks, today, weekStart)}
          othersOnToday={shownOnToday - (dialog.habit?.showOnToday ? 1 : 0)}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteHabitDialog
          name={dialog.habit.name}
          checks={totalChecks(dialog.habit.id, checks)}
          blockTitle={data.series.find((s) => s.id === linkOn(dialog.habit, today)?.blockId)?.title}
          onArchive={() => archiveHabit(dialog.habit.id, today)}
          onDelete={() => {
            removeHabit(dialog.habit.id);
            closeDialog(false);
          }}
          onClose={() => closeDialog(false)}
        />
      )}
      {dialog?.kind === "sleep" && (
        <SleepDialog
          // The key forces a fresh form on every opening for another date
          key={dialog.date}
          open
          onOpenChange={closeDialog}
          date={dialog.date}
          logs={data.sleepLogs}
          goalMin={data.sleepGoalMin}
          clock={clock}
          today={today}
        />
      )}
    </>
  );
}
