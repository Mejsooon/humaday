"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Kbd, StatusBadge } from "@/components/controls";
import type { IsoDate } from "@/components/controls/calendar-math";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { createBlock } from "@/features/calendar/actions";
import { addBlock } from "@/features/calendar/block-change";
import { saveBlock } from "@/features/calendar/block-saves";
import { WEEKDAYS_SHORT } from "@/features/calendar/pl";
import { createBlockSchema } from "@/features/calendar/schemas";
import { addDays, weekdayOf } from "@/features/calendar/view-range";
import { createHabit, saveSleepLog, type HabitInput } from "@/features/habits/actions";
import { addHabit, newHabit } from "@/features/habits/habit-changes";
import { HABITS_SCOPE } from "@/features/habits/habit-saves";
import type { HabitsPageData } from "@/features/habits/load-habits";
import { TODAY_LIMIT } from "@/features/habits/model";
import { habitInputSchema, sleepInputSchema } from "@/features/habits/schemas";
import type { SleepLog } from "@/features/habits/sleep";
import { useHealthConsent } from "@/features/health/health-gate";
import type { RunInput } from "@/features/sport/actions";
import type { ActivityKind } from "@/features/sport/activities";
import type { ActivityInput } from "@/features/sport/activity-actions";
import { openGymLog } from "@/features/sport/gym-actions";
import { activityInputSchema, runInputSchema } from "@/features/sport/schemas";
import { inputError } from "@/lib/input-error";
import { addActivity, addGymPlan, addRun } from "@/features/sport/sport-saves";
import type { ActionResult } from "@/lib/action-result";
import { save } from "@/lib/saves";
import { parseQuickAdd, type QuickAdd } from "./quick-add";
import { showLimit } from "@/features/plan/limits";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
const EXAMPLES = [
  "bieg 10 km jutro 18:00",
  "siłownia push pt 17:00",
  "tenis sob 10–12",
  "blok nauka matma jutro 8–10",
  "sen 23:40–7:10",
  "nawyk woda 2 l",
];

const TYPES: Record<QuickAdd["type"], { name: string; letter: string; color: string; description: string }> = {
  run: { name: "Bieg", letter: "B", color: "bg-[#fff1e8] text-[#9a3412]", description: "Zapiszemy jako zaplanowany bieg w Sporcie i w kalendarzu. Czas i tempo uzupełnisz po treningu." },
  gym: { name: "Trening siłowy", letter: "S", color: "bg-[#f4f4f5] text-[#3f3f46]", description: "Zaplanujemy trening. Serie wpiszesz po nim." },
  other: { name: "Aktywność", letter: "A", color: "bg-[#f4f4f5] text-[#3f3f46]", description: "Zapiszemy jako trening w Sporcie, w jej kolorze." },
  sleep: { name: "Sen", letter: "Z", color: "bg-[#eef2fd] text-[#2643a8]", description: "Zapiszemy jako ostatnią noc w Nawykach i śnie." },
  habit: { name: "Nawyk", letter: "N", color: "bg-[#ecf5ee] text-[#2f5239]", description: "Dodamy nowy nawyk do odhaczania na ekranie Dziś." },
  block: { name: "Blok", letter: "▦", color: "bg-[#ecf8f0] text-[#14532d]", description: "Zapiszemy jako blok w kalendarzu. Kategorię i zadania dodasz w dymku bloku." },
};

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export function QuickAddDialog({
  today,
  nowMin,
  templates,
  kinds,
  sleepLogs,
  onFullForm,
  onClose,
  initialText = "",
  loading = false,
}: {
  today: IsoDate;
  nowMin: number;
  templates: { id: string; name: string }[];
  kinds: ActivityKind[];
  // Last night's entry: feeling, tags and note stay after the times change
  sleepLogs: SleepLog[];
  onFullForm: (type: QuickAdd["type"]) => void;
  onClose: () => void;
  initialText?: string;
  // The dialog's data has not arrived yet: the field works, saving and recognition wait
  loading?: boolean;
}) {
  const router = useRouter();
  const health = useHealthConsent();
  const [text, setText] = useState(initialText);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // Blocks a double save (two Enters before the pending state updates)
  const submitting = useRef(false);

  const p = parseQuickAdd(text, today, templates, kinds);
  const type = TYPES[p.type];
  // Without the consent to health data workouts and sleep are not saved
  const closed = !health && p.type !== "block" && p.type !== "habit";
  // Default time: today the nearest full hour, on other days 9:00 (block) or 18:00 (workout)
  const start =
    p.startMin ??
    (p.date === today
      ? Math.min((Math.floor(nowMin / 60) + 1) * 60, 23 * 60)
      : p.type === "block"
        ? 9 * 60
        : 18 * 60);
  const lengthMin = p.endMin === null || p.startMin === null ? null : (p.endMin - p.startMin + 1440) % 1440;
  const lengthText = lengthMin === null ? "—" : `${Math.floor(lengthMin / 60)} h${lengthMin % 60 ? ` ${lengthMin % 60} min` : ""}`;

  // Gym later than now is a plan; without a time or earlier the workout has already happened, so its log opens
  const plansGym = p.date > today || (p.date === today && p.startMin !== null && p.startMin > nowMin);

  const name = p.type === "other" ? p.activity!.name : type.name;
  const dayText =
    p.type === "sleep"
      ? "ostatnia noc"
      : `${p.date === today ? "dziś, " : p.date === addDays(today, 1) ? "jutro, " : ""}${WEEKDAYS_SHORT[weekdayOf(p.date)]} ${p.date.slice(8, 10)}.${p.date.slice(5, 7)}`;
  const timeRange =
    p.type === "habit"
      ? "—"
      : p.type === "sleep"
        ? p.startMin !== null && p.endMin !== null
          ? `${hhmm(p.startMin)}–${hhmm(p.endMin)}`
          : "—"
        : p.endMin !== null && p.startMin !== null
          ? `${hhmm(p.startMin)}–${hhmm(p.endMin)}`
          : p.startMin !== null
            ? hhmm(p.startMin)
            : "—";
  const lastCell: [string, string] =
    p.type === "run"
      ? ["Dystans", p.distanceKm === null ? "—" : `${String(p.distanceKm).replace(".", ",")} km`]
      : p.type === "gym"
        ? ["Szablon", p.template?.name ?? "pusty"]
        : p.type === "habit"
          ? ["Powtarzanie", "codziennie"]
          : ["Czas trwania", lengthText];

  const isEmpty = text.trim() === "";
  const timeLabel = p.type === "sleep" ? "Od–do" : p.endMin !== null ? "Godziny" : "Godzina";
  const missing = [
    ...(timeRange === "—" && p.type !== "habit" ? [timeLabel] : []),
    ...(lastCell[1] === "—" ? [lastCell[0]] : []),
  ].map((e) => e.toLowerCase());

  async function submit() {
    if (isEmpty || loading || closed || submitting.current) return;
    const problem =
      (p.type === "block" || p.type === "habit") && p.title === ""
        ? "Dopisz nazwę."
        : p.type === "sleep" && (p.startMin === null || p.endMin === null)
          ? "Podaj godziny snu, np. 23:40–7:10."
          : p.type === "block" && p.endMin !== null && p.startMin !== null && p.endMin <= p.startMin
            ? "Blok nie może przechodzić przez północ."
            : "";
    if (problem) {
      setError(problem);
      return;
    }
    submitting.current = true;
    const announceAdded = (description?: string) =>
      toast.success(`Dodano: ${name.toLowerCase()} · ${dayText}${timeRange === "—" ? "" : `, ${timeRange}`}`, { duration: 6000, description });
    if (p.type === "block") {
      const id = crypto.randomUUID();
      const fields = { id, title: p.title, categoryId: null, date: p.date, startMin: start, durationMin: lengthMin ?? Math.min(60, 1440 - start), recurrence: null, note: "", remind: true };
      const parsed = createBlockSchema.safeParse(fields);
      if (!parsed.success) {
        submitting.current = false;
        setError(parsed.error.issues[0].message);
        return;
      }
      void saveBlock({ blockId: id, creates: true, change: addBlock(id, fields), send: () => createBlock(fields), onSaved: () => announceAdded() });
      onClose();
      return;
    }
    if (p.type === "gym" && !plansGym) {
      setPending(true);
      setError("");
      const log = await openGymLog({ date: p.date, start: p.startMin === null ? undefined : hhmm(p.startMin), templateId: p.template?.id }).catch(() => null);
      submitting.current = false;
      setPending(false);
      if (!log?.ok || !log.id) {
        setError(log && !log.ok ? log.message : SAVE_ERROR);
        if (log) showLimit(log);
        return;
      }
      // An existing plan with another time may come back: the log shows the typed one
      router.push(`/sport/trening/${log.id}${p.startMin === null ? "" : `?data=${p.date}&godzina=${hhmm(p.startMin)}`}`);
      onClose();
      return;
    }
    const refused = saveInBackground(announceAdded);
    if (refused) {
      submitting.current = false;
      setError(refused);
      return;
    }
    onClose();
  }

  // Everything that has no screen to open: the first problem the server would report, "" = the save is on its way
  function saveInBackground(announceAdded: (description?: string) => void): string {
    const options = { text: "", onSaved: () => announceAdded() };
    if (p.type === "run") {
      const input: RunInput = { kind: p.runKind, date: p.date, start: hhmm(start), distanceKm: p.distanceKm, durationS: null, difficulty: null, note: "", showInCalendar: true, plannedMin: null, feeling: null };
      const problem = inputError(runInputSchema, input);
      if (!problem) addRun(input, null, options);
      return problem;
    }
    if (p.type === "gym") {
      const durationMin = lengthMin || 90;
      const endMin = start + durationMin;
      addGymPlan(
        { templateId: p.template?.id, date: p.date, start: hhmm(start), end: hhmm(endMin % 1440), endDate: addDays(p.date, Math.floor(endMin / 1440)), showInCalendar: true },
        p.template,
        start,
        durationMin,
        options,
      );
      return "";
    }
    if (p.type === "other") {
      const activity = p.activity!;
      const input: ActivityInput = { kind: activity.name, color: activity.color, hasDistance: activity.hasDistance, done: false, date: p.date, start: hhmm(start), durationS: lengthMin ? lengthMin * 60 : null, distanceKm: activity.hasDistance ? p.distanceKm || null : null, difficulty: null, note: "", showInCalendar: true };
      const problem = inputError(activityInputSchema, input);
      if (!problem) addActivity(input, activity.met, null, options);
      return problem;
    }
    if (p.type === "sleep") {
      const night = sleepLogs.find((l) => l.date === today);
      const log = { date: today, sleptAt: hhmm(p.startMin!), wokeAt: hhmm(p.endMin!), minutes: null, feeling: night?.feeling ?? null, tags: night?.tags ?? [], note: night?.note ?? null, wakeups: night?.wakeups ?? null };
      const problem = inputError(sleepInputSchema, log);
      if (!problem) {
        void save<HabitsPageData, ActionResult>({
          scope: HABITS_SCOPE,
          key: `sleep|${today}`,
          change: (d) => ({ ...d, sleepLogs: [...d.sleepLogs.filter((l) => l.date !== today), log].sort((a, b) => (a.date < b.date ? -1 : 1)) }),
          send: () => saveSleepLog(log),
          onSaved: options.onSaved,
        });
      }
      return problem;
    }
    const id = crypto.randomUUID();
    const input: HabitInput = { name: p.title, schedule: { type: "daily", weekdays: [], timesPerWeek: null }, remindAt: null, showOnToday: true };
    const habit = { ...newHabit(id, input, today), createdAt: new Date().toISOString() };
    const problem = inputError(habitInputSchema, input);
    if (!problem) {
      void save<HabitsPageData, Awaited<ReturnType<typeof createHabit>>>({
        scope: HABITS_SCOPE,
        key: id,
        creates: true,
        change: (d) => addHabit(d, { ...habit, showOnToday: d.todayCount < TODAY_LIMIT }),
        send: () => createHabit(input, { fitToday: true, id }),
        onSaved: ({ hiddenFromToday }) => announceAdded(hiddenFromToday ? "Bez ekranu Dziś: jest tam już 5 nawyków." : undefined),
      });
    }
    return problem;
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-[120px] w-[min(620px,calc(100%-32px))] translate-y-0 gap-0 overflow-hidden rounded-[10px] border-black/[.07] p-0 shadow-lg sm:max-w-[620px]"
      >
        <DialogTitle className="sr-only">Szybkie dodawanie</DialogTitle>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-center gap-3 border-b border-black/[.07] px-[22px] py-5">
            <Plus size={18} aria-hidden="true" className="flex-none text-[#52525b]" />
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError("");
              }}
              aria-label="Co chcesz dodać?"
              placeholder={health ? "Np. bieg 10 km jutro 7:00" : "Np. blok nauka jutro 18–20"}
              maxLength={80}
              className="min-w-0 flex-1 border-0 bg-transparent text-base leading-6 outline-none"
            />
            <Kbd>esc</Kbd>
          </div>

          {!isEmpty && loading && (
            <p role="status" className="mx-[22px] mt-5 mb-0 text-[13px] leading-[18px] text-muted-foreground">
              Wczytuję…
            </p>
          )}
          {!isEmpty && !loading && (
            <div data-testid="recognized" role="status" aria-live="polite" className="mx-[22px] mt-5 rounded-lg border border-black/[.07] bg-black/[.02] px-5 py-[18px]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Rozpoznane</span>
                <StatusBadge tone="green">{name}</StatusBadge>
              </div>
              <dl className="m-0 grid grid-cols-4 gap-3">
                {[
                  ["Typ", name],
                  ["Dzień", dayText],
                  [timeLabel, timeRange],
                  lastCell,
                ].map(([label, value], i) => (
                  <div key={label} className="min-w-0">
                    <dt className="font-mono text-xs tracking-[.06em] text-muted-foreground uppercase">{label}</dt>
                    <dd className={`m-0 mt-0.5 flex items-center gap-1.5 overflow-hidden font-semibold text-ellipsis whitespace-nowrap tabular-nums ${value === "—" ? "text-muted-foreground" : ""}`}>
                      {i === 0 && (
                        <span aria-hidden="true" className={`grid size-[22px] flex-none place-items-center rounded-md text-xs font-bold ${type.color}`}>
                          {type.letter}
                        </span>
                      )}
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="m-0 mt-2.5 text-xs text-muted-foreground">
                {closed
                  ? "To dane o zdrowiu. Włącz je w Ustawieniach, w zakładce Konto."
                  : p.type === "gym" && !plansGym
                  ? "Otworzymy wpis treningu, w którym dodasz ćwiczenia i serie."
                  : p.type === "other" && p.activity ? `Zapiszemy jako trening „${p.activity.name}” w Sporcie, w jej kolorze.` : type.description}
              </p>
              {missing.length > 0 && !closed && (
                <p className="m-0 mt-1.5 text-xs text-warning-foreground">
                  {`Nie rozpoznano: ${missing.join(", ")}. Dopisz w tekście albo uzupełnij w pełnym formularzu.`}
                </p>
              )}
            </div>
          )}
          {isEmpty && (
            <p className="mx-[22px] mt-5 mb-0 text-[13px] leading-[18px] text-muted-foreground">
              Napisz, co chcesz dodać: {health ? "bieg, trening, blok, sen albo nawyk" : "blok albo nawyk"}. Dzień i godzinę rozpoznamy z tekstu.
            </p>
          )}
          {error && (
            <p role="alert" className="mx-[22px] mt-3 mb-0 text-[13px] text-destructive-foreground">
              {error}
            </p>
          )}
          <div className="px-[22px] pt-5">
            <span className="text-xs text-muted-foreground">Przykłady</span>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {EXAMPLES.filter((x) => health || /^(blok|nawyk)/.test(x)).map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={x === text}
                  onClick={() => setText(x)}
                  className="h-9 cursor-pointer rounded-md border border-black/10 bg-white px-3.5 text-[13px] font-medium text-[#3f3f46] hover:bg-black/[.04] aria-pressed:bg-black/[.06] aria-pressed:text-foreground"
                >
                  {x}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-[22px] flex items-center gap-2.5 border-t border-black/[.07] bg-black/[.02] py-3.5 pr-4 pl-3">
            <Button type="button" variant="ghost" size="sm" className="text-[13.5px] hover:bg-black/[.04]" disabled={loading || closed} onClick={() => onFullForm(p.type)}>
              Otwórz pełny formularz
            </Button>
            <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>↵</Kbd> zapisz
            </span>
            <Button type="submit" size="sm" className="text-[13.5px]" disabled={isEmpty || pending || loading || closed}>
              {isEmpty || loading ? "Dodaj" : `Dodaj: ${name.toLowerCase()}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
