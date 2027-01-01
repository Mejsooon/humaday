"use client";

// The whole state lives here: clock, dialogs, address parameters and saves; every change of a workout is visible at
// once
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Dumbbell, Search } from "lucide-react";
import { toast } from "sonner";

import { MONTHS, type IsoDate } from "@/components/controls/calendar-math";
import { useConfirm } from "@/components/controls";
import { KpiRow } from "@/components/kpi-row";
import { PageHeading } from "@/components/page-heading";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button as UiButton } from "@/components/ui/button";
import { minutesNow } from "@/features/calendar/load-calendar";
import { SlotDialog } from "@/features/calendar/slot-dialog";
import { type Slot } from "@/features/calendar/slot-model";
import { addDays, isoWeekNumber } from "@/features/calendar/view-range";
import { openSearch } from "@/features/search/open-search";
import { afterSaves, finishSaves } from "@/lib/saves";
import { cn } from "@/lib/utils";
import { activityKinds } from "./activities";
import { ActivityDialog } from "./activity-dialog";
import { ActivitySteps } from "./activity-steps";
import { openGymLog } from "./gym-actions";
import type { SportData } from "./load-sport";
import { takeSportAsk } from "./link-request";
import { MissedDialog } from "./missed-dialog";
import { hhmm, parseHour, sportItemHref, sportStatus, type RunKind, type SkipReason, type SportItem } from "./model";
import { runContext } from "./overview-model";
import { PlanDialog } from "./plan-dialog";
import { PlanSteps } from "./plan-steps";
import { RunDialog } from "./run-dialog";
import { RunResultDialog } from "./run-result-dialog";
import { RunSteps } from "./run-steps";
import { SportAddMenu } from "./sport-add-menu";
import { SAVE_ERROR } from "./sport-dialog";
import { SportEmpty } from "./sport-empty";
import { SportHistory } from "./sport-history";
import { SportOwn } from "./sport-own";
import { RecordsPanel, UpcomingPanel } from "./sport-panels";
import {
  afterDiscard,
  copyWorkout,
  deleteQuestion,
  deleteWorkouts,
  discardDraft,
  extendWorkout,
  missWorkout,
  moveWorkout,
  restoreWorkout,
  useSportSaves,
  workoutKey,
  workoutSaved,
} from "./sport-saves";
import { SportTime } from "./sport-time";
import { SportWeek, type PlanPrefill } from "./sport-week";
import { monthReadouts, ownReadouts, ownSummary, sportKpis } from "./stats-model";
import { useSportClock } from "./use-sport-clock";
import { isOwn, ownSport, ownSports, planDay, weekModel, weekRange, } from "./week-model";

const BTN = "border-black/10 bg-white hover:bg-[#f6f6f6] hover:text-foreground has-[>svg]:px-4";
const BTN_S = "border-black/10 bg-white px-3 hover:bg-[#f6f6f6] hover:text-foreground";
const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";

export function SportView({
  data: server,
  selectedKey,
  newGym,
  runId = null,
  newRun = null,
  deleteKey = null,
  planBack = null,
}: {
  data: SportData;
  // `?wybrany={key}` (from the main calendar): the popover of this workout is open at once
  selectedKey: string | null;
  // `?nowy=silownia&data&godzina`: a gym log opened at once, the plan dialog in the future (null in a field = today /
  // just finished)
  newGym: { date: IsoDate | null; start: string | null } | null;
  // `?bieg={id}`: run dialog to edit or complete
  runId?: string | null;
  // `?nowy=bieg&data&godzina`: dialog of a new run (null in a field = today / now)
  newRun?: { date: IsoDate | null; start: string | null } | null;
  // `?usun={key}`: deletion from another screen, which has already asked; here the workout disappears
  deleteKey?: string | null;
  // `?plan={day}&od&do&szablon&trening`: back from the template editor to the plan dialog with the same schedule;
  // `?plan={day}&rodzaj&km`: "Zaplanuj ten bieg" from Today
  planBack?: { date: IsoDate; start?: string; end?: string; templateId?: string; itemKey: string | null; run?: { runKind: RunKind; distanceText?: string } } | null;
}) {
  const router = useRouter();
  const data = useSportSaves(server);
  const { profile, month, today } = data;
  const { timezone } = profile;

  const clock = useSportClock({ today, nowMin: data.nowMin, timezone });

  const { confirm, confirmDialog } = useConfirm();
  const items = useMemo(() => data.items.filter((i) => i.key !== deleteKey), [data.items, deleteKey]);

  const details = useMemo(
    () => ({ exercises: data.exercises, setsHistory: data.setsHistory, templates: data.templates, profile }),
    [data.exercises, data.setsHistory, data.templates, profile],
  );
  // Own sport (without running and gym in the settings): the week, side blocks and numbers show only this sport; the
  // history has the "Wszystkie" tab
  const own = useMemo(() => ownSport(profile.tracked), [profile.tracked]);
  // There may be several tracked sports: the goal, numbers and card concern the first, the other views all of them
  const ownList = useMemo(() => ownSports(profile.tracked), [profile.tracked]);
  const visible = useMemo(() => (own ? items.filter((i) => isOwn(i, ownList)) : items), [items, own, ownList]);
  const week = useMemo(() => weekModel(visible, profile, clock), [visible, profile, clock]);
  const monthNumbers = useMemo(
    () => (own ? ownReadouts(items, own.name, clock) : monthReadouts(items, details, clock)),
    [own, items, details, clock],
  );
  // Records: without gym sets when gym is hidden
  const visibleDetails = useMemo(() => (own ? { ...details, setsHistory: [] } : details), [own, details]);
  const summary = useMemo(() => (own ? ownSummary(items, own.name, clock) : null), [own, items, clock]);
  const ownColor = own ? activityKinds(data.activityKinds).find((k) => k.name.toLowerCase() === own.name.toLowerCase())?.color : undefined;

  const [selected, setSelected] = useState<string | null>(selectedKey);
  // `?wybrany=` leads to a popover in the calendar
  const [mode, setMode] = useState<"list" | "calendar">(selectedKey ? "calendar" : "list");

  // New server data (Next 16 Activity keeps the route in memory, so the state is set during render): `wybrany` in the
  // address opens its popover (also when coming again from the calendar), and another month closes popovers.
  const [dataFor, setDataFor] = useState(server);
  if (dataFor !== server) {
    setDataFor(server);
    if (selectedKey) {
      setSelected(selectedKey);
      setMode("calendar");
    } else if (dataFor.month !== month) {
      setSelected(null);
    }
  }
  // A workout that is deleted (or outside the data) has no popover
  if (selected !== null && !items.some((i) => i.key === selected)) {
    setSelected(null);
  }

  // `?wybrany=` leaves the address right after it is taken over (otherwise each refresh would open the popover again),
  // not when the popover closes: a click on a link closes it too, and clearing would interrupt that navigation. A
  // workout of another month (an old or shortened link) first moves to its month. Once per key and month.
  const takenKey = useRef<string | null>(null);
  useEffect(() => {
    const takingKey = selectedKey && `${selectedKey}|${month}`;
    if (takenKey.current === takingKey) return;
    takenKey.current = takingKey;
    if (selectedKey === null) return;
    const item = items.find((i) => i.key === selectedKey);
    const href = item && item.date.slice(0, 7) !== month ? sportItemHref(item) : `/sport?miesiac=${month}`;
    router.replace(href, { scroll: false });
  }, [selectedKey, items, month, router]);

  // `onConfirm` runs once the answer is yes, before the workouts disappear
  function askDelete(list: SportItem[], onConfirm?: () => void) {
    confirm({
      ...deleteQuestion(list),
      onConfirm: () => {
        onConfirm?.();
        deleteWorkouts(list);
      },
    });
  }

  // `?usun=`: one deletion and a clean address. The workout may be gone (refreshed address).
  const handledDelete = useRef<string | null>(null);
  useEffect(() => {
    if (deleteKey === null) {
      handledDelete.current = null;
      return;
    }
    if (handledDelete.current === deleteKey) return;
    handledDelete.current = deleteKey;
    const item = data.items.find((i) => i.key === deleteKey);
    if (takeSportAsk(`usun:${deleteKey}`) && item) deleteWorkouts([item]);
    router.replace(`/sport?miesiac=${month}`, { scroll: false });
  }, [deleteKey, data.items, month, router]);

  // The run dialog follows from the address; closing clears the address (the month stays) and hides the dialog at once
  const runKey = runId ? `b|${runId}` : newRun ? `n|${newRun.date ?? ""}|${newRun.start ?? ""}` : null;
  const [closedRun, setClosedRun] = useState<string | null>(null);
  if (closedRun !== null && runKey !== closedRun) {
    setClosedRun(null);
  }
  const editedRun = runId ? (items.find((i) => i.kind === "run" && i.sessionId === runId) ?? null) : null;
  // A schedule in the future (such as from the calendar grid): planning opens instead of saving
  const runToPlan = newRun !== null && ((newRun.date ?? today) > today || ((newRun.date ?? today) === today && (parseHour(newRun.start ?? "") ?? 0) > clock.nowMin));
  const runDialogOpen = runKey !== null && runKey !== closedRun && ((newRun !== null && !runToPlan) || editedRun !== null);
  // A plan whose time has come gets the result dialog; a future plan and a completed run get the editor. Chosen once
  // per address, so that neither the passing time nor fresh data replaces an open dialog.
  const [urlDialog, setUrlDialog] = useState<{ key: string; result: boolean } | null>(null);
  if (runKey === null ? urlDialog !== null : urlDialog?.key !== runKey && runDialogOpen) {
    setUrlDialog(
      runKey === null
        ? null
        : { key: runKey, result: editedRun !== null && editedRun.planned && sportStatus(editedRun, clock) !== "planned" },
    );
  }
  function closeRun() {
    setClosedRun(runKey);
    router.replace(`/sport?miesiac=${month}`, { scroll: false });
  }

  // "Now" in the profile time zone, rounded down to 15 min (a new workout from the button)
  function currentTime() {
    const min = minutesNow(timezone);
    return hhmm(min - (min % 15));
  }

  // The run dialog reads its state from the address: `?bieg={id}` or `?nowy=bieg&data&godzina`
  function openRun(req: { sessionId: string } | { date: IsoDate; start: string }) {
    router.push(
      "sessionId" in req
        ? `/sport?miesiac=${month}&bieg=${req.sessionId}`
        : `/sport?miesiac=${month}&nowy=bieg&data=${req.date}&godzina=${req.start}`,
      { scroll: false },
    );
  }

  // A new workout in steps or, with `item`, the editor of a planned one
  const [plan, openPlan] = useState<PlanPrefill | null>(null);

  // `?plan=`: the plan dialog once per visit and a clean address. The template or workout may be gone, then only the
  // schedule stays.
  const handledPlan = useRef(false);
  useEffect(() => {
    if (planBack === null) {
      handledPlan.current = false;
      return;
    }
    if (handledPlan.current) return;
    handledPlan.current = true;
    const { itemKey, templateId, run, ...schedule } = planBack;
    const item = data.items.find((i) => i.key === itemKey && i.planned);
    const known = templateId === "pusty" ? null : data.templates.some((t) => t.id === templateId) ? templateId : undefined;
    openPlan(run ? { kind: "run", ...schedule, ...run } : { kind: "gym", ...schedule, templateId: known, item });
    router.replace(`/sport?miesiac=${month}`, { scroll: false });
  }, [planBack, data.items, data.templates, month, router]);

  const edit = (item: SportItem) => openPlan({ kind: item.kind, item });

  // Not while typing and not with an open dialog, popover or menu
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== "p" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      e.preventDefault();
      openPlan(own ? { kind: "other" } : {});
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [own]);

  // Protects from a second log after a double click
  const opening = useRef(false);
  async function goToLog(action: Parameters<typeof afterDiscard>[0]) {
    if (opening.current) return;
    opening.current = true;
    // Deletions on their way first: a discarded draft of this workout would come back as this log and disappear
    const result = await afterDiscard(async () => {
      await finishSaves();
      return action();
    }).catch(() => null);
    opening.current = false;
    if (result?.ok && result.id) router.push(`/sport/trening/${result.id}`);
    else if (!(result && "superseded" in result)) toast.error(result && !result.ok ? result.message : SAVE_ERROR);
  }

  // `?nowy=silownia`: open the log once and replace the address with the workout screen (going back does not open
  // another one); a future schedule gets the plan dialog instead of a log. The ref resets when the parameters leave the
  // address: Next 16 Activity keeps the screen in memory, and the same calendar slot must work again. A new run with a
  // future schedule goes to the plan too; the others are opened by the dialog above.
  const newDate = newGym ? (newGym.date ?? today) : runToPlan ? (newRun?.date ?? today) : null;
  const newStart = (newGym ?? newRun)?.start ?? undefined;
  const newKind = newGym ? ("gym" as const) : ("run" as const);
  const newPlan = newDate !== null && (newDate > today || (newDate === today && (parseHour(newStart ?? "") ?? 0) > clock.nowMin));
  const handledNew = useRef<string | null>(null);
  useEffect(() => {
    if (newDate === null) {
      handledNew.current = null;
      return;
    }
    const key = `${newKind}|${newDate}|${newStart}`;
    if (handledNew.current === key) return;
    handledNew.current = key;
    // Taken also for a plan, so that the marker does not wait for a later address from outside
    const asked = takeSportAsk("silownia");
    void (async () => {
      if (newPlan) {
        openPlan({ kind: newKind, date: newDate, start: newStart });
        router.replace(`/sport?miesiac=${month}`, { scroll: false });
        return;
      }
      // Opened from outside: the entry is made only after a click
      if (!asked) {
        router.replace(`/sport?miesiac=${month}`, { scroll: false });
        toast("Zapisać nowy trening siłowy?", {
          action: { label: "Otwórz wpis", onClick: () => void goToLog(() => openGymLog({ date: newDate, start: newStart })) },
        });
        return;
      }
      await finishSaves();
      const result = await openGymLog({ date: newDate, start: newStart }).catch(() => null);
      if (result?.ok && result.id) {
        router.replace(`/sport/trening/${result.id}`);
        return;
      }
      toast.error(result && !result.ok ? result.message : SAVE_ERROR);
      router.replace(`/sport?miesiac=${month}`);
    })();
    // goToLog only calls the stable `router`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newDate, newStart, newPlan, newKind, month, router]);

  // Dialog of another sport (item: null = new workout, `date` = its day instead of today) and of a run result
  const [activity, setActivity] = useState<{ item: SportItem | null; date?: IsoDate } | null>(null);
  const [runResult, setRunResult] = useState<{ item: SportItem; mode: "save" | "done" } | null>(null);

  // From tomorrow a plan, up to today a save with this day
  function addOnDay(kind: SportItem["kind"], date: IsoDate) {
    if (date > today) openPlan({ kind, date });
    else if (kind === "run") openRun({ date, start: currentTime() });
    else if (kind === "other") setActivity({ item: null, date });
    // A past day with a time: without it, right after midnight the log would land on the day before
    else void goToLog(() => openGymLog(date === today ? { date } : { date, start: currentTime() }));
  }

  function enterResult(i: SportItem, mode: "save" | "done") {
    if (i.kind === "run") {
      setRunResult({ item: i, mode });
      return;
    }
    if (i.kind === "other") {
      setActivity({ item: i });
      return;
    }
    const { sessionId, templateId } = i;
    // A missed template day is saved without sets, under its plan day: openGymLog adds empty sets, and the workout
    // stops being missed only after "Zapisz trening"
    const skippedWithoutSets = i.skippedAt && templateId && i.templateDate && !data.setsHistory.some((s) => s.sessionId === sessionId);
    if (sessionId === null || skippedWithoutSets) {
      const occurrenceDate = i.templateDate ?? planDay(i);
      void goToLog(() =>
        afterSaves(workoutKey(i), () => openGymLog({ date: i.date, start: hhmm(i.startMin), templateId: templateId ?? undefined, occurrenceDate })),
      );
    } else {
      // A workout planned a moment ago has no screen until it is saved
      void workoutSaved(i).then((saved) => saved.ok && router.push(`/sport/trening/${saved.id}`));
    }
  }

  // Gym without a log or missed shows a popover in the calendar: opening alone neither creates a log nor restores the
  // plan
  function openItem(i: SportItem) {
    if (i.kind === "gym" && (i.sessionId === null || sportStatus(i, clock) === "missed")) {
      if (i.date.slice(0, 7) !== month) {
        router.push(sportItemHref(i), { scroll: false });
        return;
      }
      setMode("calendar");
      setSelected(i.key);
    } else if (i.kind === "other") {
      // A plan before its time is a change of the plan, after it a result
      if (sportStatus(i, clock) === "planned") edit(i);
      else setActivity({ item: i });
    }
    else if (i.kind === "run" && i.sessionId) openRun({ sessionId: i.sessionId });
    else enterResult(i, "save");
  }

  const [missed, setMissed] = useState<SportItem | null>(null);
  const [picking, setPicking] = useState<{ item: SportItem; duplicate: boolean } | null>(null);
  // The workout from which the dialog was opened gets focus after closing (when it is gone, the week card or the
  // history gets it)
  const dialogItem = useRef<string | null>(null);
  const dialogCard = useRef<HTMLDivElement | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  function askFrom(item: SportItem, origin = card) {
    dialogItem.current = item.key;
    dialogCard.current = origin.current;
  }
  function askMissed(item: SportItem, origin = card) {
    askFrom(item, origin);
    setMissed(item);
  }
  function pickSlot(item: SportItem, duplicate: boolean, origin = card) {
    askFrom(item, origin);
    setPicking({ item, duplicate });
  }
  function returnFocus(e: Event) {
    e.preventDefault();
    // "Wybierz termin" took the place of the missed dialog and already holds focus
    if (document.querySelector("[data-slot=dialog-content]")) return;
    const focusTargets = [...(dialogCard.current?.querySelectorAll<HTMLElement>("[data-workout]") ?? [])];
    (focusTargets.find((k) => k.dataset.workout === dialogItem.current) ?? dialogCard.current?.querySelector<HTMLElement>("section"))?.focus();
  }
  function leaveMissed(i: SportItem, reason: SkipReason | null) {
    missWorkout(i, reason);
    // A template occurrence comes back from the server as a session with a new key, so its tile is about to disappear
    if (!i.sessionId) dialogItem.current = null;
    setMissed(null);
  }
  function saveSlot({ item: i, duplicate }: { item: SportItem; duplicate: boolean }, to: Slot) {
    if (duplicate) copyWorkout(i, to, month);
    else moveWorkout(i, to, month);
    if (!duplicate && !i.sessionId) dialogItem.current = null;
    setPicking(null);
  }
  const skip = (i: SportItem) => missWorkout(i, null);

  const runProps = { today, profile, ...runContext(items, profile, today, editedRun?.key), shown: month };

  // New account: nothing saved, no unfinished log and no template (a template alone gives the regular screen)
  const { draft } = data;
  const isNewAccount = data.items.length === 0 && data.templates.length === 0 && data.draft === null;

  return (
    <div data-testid="web-sport" className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title="Sport"
        webBefore={
          <UiButton variant="outline" className={cn(BTN, "gap-1.5 font-normal text-[#52525b] hover:text-[#52525b]")} onClick={() => openSearch("sport")}>
            <Search aria-hidden="true" className="size-[15px]" />
            Szukaj treningów
          </UiButton>
        }
        webAction={
          <>
            <UiButton asChild variant="outline" className={cn(BTN, "gap-1.5")}>
              <Link href="/sport/szablony">
                <ClipboardList aria-hidden="true" className="size-[15px]" />
                Szablony
              </Link>
            </UiButton>
            <UiButton asChild variant="outline" className={cn(BTN, "gap-1.5")}>
              <Link href="/sport/cwiczenia">
                <Dumbbell aria-hidden="true" className="size-[15px]" />
                Ćwiczenia
              </Link>
            </UiButton>
            <SportAddMenu
              templates={data.templates}
              onRun={() => openRun({ date: today, start: currentTime() })}
              onEmptyGym={() => void goToLog(() => openGymLog({ date: today }))}
              onTemplate={(templateId) => void goToLog(() => openGymLog({ date: today, templateId }))}
              onActivity={() => setActivity({ item: null })}
              onPlan={() => openPlan({})}
            />
          </>
        }
      />

      <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
        {!isNewAccount && (
          <PageHeading
            // ISO number from the middle of the week (a week from Sunday starts in the previous one)
            label={`01 · Sport · ${MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)} · tydz. ${isoWeekNumber(addDays(week.from, 3))}`}
            title="Sport"
            after={weekRange(week.from, week.to)}
            spaceBelow
          >
            <UpcomingPanel items={visible} data={visibleDetails} clock={clock} onSkip={skip} onReschedule={edit} />
            <RecordsPanel items={visible} data={visibleDetails} clock={clock} />
          </PageHeading>
        )}

        {draft && (
          <div className="flex items-center gap-2 rounded-[12px] border border-black/[.07] bg-white px-7 py-3 text-sm shadow-xs">
            <span className="min-w-0 flex-1 truncate">
              Niedokończony wpis: <b className="font-medium">{draft.title}</b>
              {` · ${Number(draft.date.slice(8))}.${draft.date.slice(5, 7)}`}
            </span>
            <UiButton asChild variant="outline" className={BTN_S}>
              <Link href={`/sport/trening/${draft.id}`}>Dokończ</Link>
            </UiButton>
            <UiButton
              variant="ghost"
              size="sm"
              onClick={() =>
                confirm({
                  title: `Odrzucić wpis „${draft.title}”?`,
                  description: "Zniknie na stałe razem z wpisanymi seriami.",
                  confirmLabel: "Odrzuć wpis",
                  onConfirm: () => discardDraft(draft.id),
                })
              }
            >
              Odrzuć
            </UiButton>
          </div>
        )}

        {isNewAccount ? (
          <SportEmpty
            profile={profile}
            onGym={() => void goToLog(() => openGymLog({ date: today }))}
            onRun={() => openRun({ date: today, start: currentTime() })}
            onActivity={() => setActivity({ item: null })}
          />
        ) : (
          <>
            <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
              <KpiRow label="Odczyt tygodnia i miesiąca" items={sportKpis(week.goals, monthNumbers)} />
            </div>

            <div ref={card} className={cn("[animation-delay:80ms]", ENTRANCE)}>
              <SportWeek
                model={week}
                today={today}
                items={visible}
                queue={items}
                details={details}
                clock={clock}
                onMissed={(item) => askMissed(item)}
                onMove={(item) => pickSlot(item, false)}
                onDuplicate={(item) => pickSlot(item, true)}
                onSkip={skip}
                onRestore={restoreWorkout}
                onResult={enterResult}
                onOpen={openItem}
                onPlan={openPlan}
                onExtend={extendWorkout}
              />
            </div>
            <div className={cn("[animation-delay:120ms]", ENTRANCE)}>
              {own && summary ? (
                <SportOwn name={own.name} color={ownColor} summary={summary} />
              ) : (
                <SportTime items={items} weekStart={profile.weekStart} clock={clock} />
              )}
            </div>

            <div ref={history} className={cn("[animation-delay:160ms]", ENTRANCE)}>
              <SportHistory
                key={own?.name ?? ""}
                num={own ? "03" : "04"}
                items={items}
                details={details}
                clock={clock}
                month={month}
                mode={mode}
                onMode={(m) => {
                  setMode(m);
                  setSelected(null);
                }}
                selectedKey={selected}
                onSelect={setSelected}
                onAdd={addOnDay}
                onOpen={openItem}
                onDelete={(list) =>
                  askDelete(list, () => {
                    // The button disappears together with the row or popover; after the dialog has given the focus back
                    window.setTimeout(() => history.current?.querySelector<HTMLElement>("section")?.focus({ preventScroll: true }));
                  })
                }
                onResult={enterResult}
                onReschedule={edit}
                onSkip={skip}
                onMissed={(item) => askMissed(item, history)}
                onMove={(item) => pickSlot(item, false, history)}
                onDuplicate={(item) => pickSlot(item, true, history)}
                onRestore={restoreWorkout}
              />
            </div>
          </>
        )}
      </div>

      {missed && (
        <MissedDialog
          item={missed}
          status={sportStatus(missed, clock)}
          onLeave={(reason) => leaveMissed(missed, reason)}
          onMove={() => {
            setMissed(null);
            setPicking({ item: missed, duplicate: false });
          }}
          onClose={() => setMissed(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {picking && (
        <SlotDialog
          item={{ ...picking.item, workout: true }}
          duplicate={picking.duplicate}
          today={today}
          nowMin={clock.nowMin}
          clock={profile.clock}
          weekStart={profile.weekStart}
          onPick={async (to) => saveSlot(picking, to)}
          onClose={() => setPicking(null)}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {plan?.item && (
        <PlanDialog prefill={{ ...plan, item: plan.item }} data={data} onDelete={(i) => askDelete([i], () => openPlan(null))} onClose={() => openPlan(null)} />
      )}
      {plan && !plan.item && (
        <PlanSteps
          prefill={plan}
          data={{ ...data, items, nowMin: clock.nowMin }}
          ownSport={own?.name}
          onLogNow={(templateId) => void goToLog(() => openGymLog({ date: today, templateId: templateId ?? undefined }))}
          onClose={() => openPlan(null)}
        />
      )}
      {runDialogOpen &&
        (!editedRun ? (
          <RunSteps
            key={runKey}
            date={newRun?.date ?? today}
            start={newRun?.start ?? currentTime()}
            items={items}
            {...runProps}
            onPlan={(prefill) => {
              closeRun();
              openPlan(prefill);
            }}
            onClose={closeRun}
          />
        ) : urlDialog?.result ? (
          <RunResultDialog key={runKey} item={editedRun} mode="save" data={{ ...data, items }} onClose={closeRun} />
        ) : (
          <RunDialog
            key={runKey}
            item={editedRun}
            date={editedRun.date}
            start={hhmm(editedRun.startMin)}
            {...runProps}
            onClose={closeRun}
          />
        ))}
      {runResult && <RunResultDialog item={runResult.item} mode={runResult.mode} data={{ ...data, items }} onClose={() => setRunResult(null)} />}
      {activity && !activity.item && (
        <ActivitySteps
          date={activity.date ?? today}
          start={currentTime()}
          today={today}
          profile={profile}
          kinds={data.activityKinds}
          items={items}
          shown={month}
          onClose={() => setActivity(null)}
        />
      )}
      {activity?.item && (
        <ActivityDialog
          item={activity.item}
          // A result before the schedule is a workout done on another day
          date={activity.item.date > today ? today : activity.item.date}
          start={hhmm(activity.item.startMin)}
          today={today}
          profile={profile}
          kinds={data.activityKinds}
          shown={month}
          onDelete={(i) => askDelete([i], () => setActivity(null))}
          onClose={() => setActivity(null)}
        />
      )}
      {confirmDialog}
    </div>
  );
}
