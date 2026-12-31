"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";

import { StepDialog } from "@/components/step-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays } from "@/features/calendar/view-range";
import { CHIP } from "@/features/today/move-dialog";
import { cn } from "@/lib/utils";
import type { RunInput } from "./actions";
import { activityKinds, durationLabel } from "./activities";
import type { ActivityInput } from "./activity-actions";
import type { SportData } from "./load-sport";
import { DISTANCE_ERROR, estimateMinutes, formatPace, hhmm, isRunKm, parseDuration, parseHour, parseKm, sportStatus, type IsoDate, type RunKind, type SportItem } from "./model";
import { ClashNote, useDayBusy } from "./plan-busy";
import { findClash, freeTimes, minutesTo } from "./plan-times";
import { activityInputSchema, runInputSchema } from "./schemas";
import { BTN, FERR, FLD, LBL, INPUT } from "./sport-dialog";
import { SportIcon } from "./sport-icon";
import { inputError } from "@/lib/input-error";
import { addActivity, addGymPlan, addRun } from "./sport-saves";
import type { PlanPrefill } from "./sport-week";
import { DayPicker, TILE, TILE_ROW, INPUT_UNIT, MUTED_BUTTON } from "./steps";
import { shortDay, formatNumber } from "./week-model";

type Kind = SportItem["kind"];
const KINDS: [Kind, string, string][] = [
  ["gym", "Siłownia", "z szablonu albo bez"],
  ["run", "Bieg", "dystans i tempo"],
  ["other", "Inny sport", "tenis, rower, joga…"],
];
export const RUN_KINDS: [RunKind, string, string][] = [
  ["easy", "Spokojny", "Bieg spokojny"],
  ["tempo", "Tempowy", "Bieg tempowy"],
  ["intervals", "Interwały", "Interwały"],
  ["long", "Długi", "Długi bieg"],
];

export function PlanSteps({
  prefill,
  data,
  ownSport,
  flush,
  onLogNow,
  onClose,
}: {
  prefill: PlanPrefill;
  data: SportData;
  ownSport?: string;
  // Deferred deletions go before the save
  flush?: () => Promise<boolean>;
  // Log of a gym workout from the selected template
  onLogNow?: (templateId: string | null) => void;
  onClose: () => void;
}) {
  const { today, nowMin, profile, templates } = data;
  const sportKinds = activityKinds(data.activityKinds);
  const [step, setStep] = useState(!prefill.kind ? 1 : prefill.templateId === undefined ? 2 : 3);
  const [kind, setKind] = useState<Kind | null>(prefill.kind ?? null);
  // undefined = not chosen yet, null = no template
  const [templateId, setTemplateId] = useState<string | null | undefined>(prefill.templateId);
  const [sport, setSport] = useState(sportKinds.find((k) => k.name.toLowerCase() === ownSport?.toLowerCase())?.name ?? "");
  // Races are not planned: coming from "Zapisz bieg" they turn into an easy run
  const [runKind, setRunKind] = useState<RunKind>(RUN_KINDS.find(([k]) => k === prefill.runKind)?.[0] ?? "easy");
  const [distance, setDistance] = useState(prefill.distanceText ?? "8");
  const [paceText, setPaceText] = useState("5:45");
  const [day, setDay] = useState<IsoDate>(prefill.date && prefill.date >= today ? prefill.date : addDays(today, 1));
  // The chosen free slot; null = the latest of the suggestions
  const [freeStart, setFreeStart] = useState<number | null>(null);
  // A time typed by hand stays after the day and workout change. `min` = a duration other than that of the workout: a
  // number from the end field, null = a bad end, undefined = the duration of the workout
  const [manual, setManual] = useState<{ from: string; until: string; min?: number | null } | null>(
    prefill.start ? { from: prefill.start, until: "" } : null,
  );
  const [error, setError] = useState("");

  const selected = templates.find((t) => t.id === templateId) ?? null;
  const km = parseKm(distance);
  const paceS = parseDuration(paceText);
  const runMin = isRunKm(km) && paceS ? Math.max(1, Math.round((km * paceS) / 60)) : null;
  const runError = !isRunKm(km) ? DISTANCE_ERROR : !paceS ? "Tempo wpisz jako m:ss, np. 5:45." : "";
  const workoutMin = kind === "gym" ? estimateMinutes(selected?.items ?? []) : kind === "run" ? (runMin ?? 60) : 60;
  const runTile = RUN_KINDS.find(([k]) => k === runKind)!;
  const name = kind === "gym" ? (selected?.name ?? "Siłownia") : kind === "run" ? runTile[2] : sport;

  const dayBusy = useDayBusy(day, null);
  const slots = dayBusy ? freeTimes(dayBusy, day, workoutMin, { today, nowMin }) : [];
  const suggestedStart = (slots.find((t) => t.startMin === freeStart) ?? slots.at(-1))?.startMin ?? null;
  const start = manual ? parseHour(manual.from) : suggestedStart;
  const durationMin = manual?.min === undefined ? workoutMin : manual.min;
  const from = manual ? manual.from : start === null ? "" : hhmm(start);
  const untilText = manual?.min !== undefined ? manual.until : start === null ? "" : hhmm((start + workoutMin) % 1440);
  const scheduleOk = start !== null && durationMin !== null && durationMin > 0;
  const clash = scheduleOk && dayBusy ? findClash(dayBusy, day, start, durationMin) : undefined;

  const recent = data.items
    .filter((i) => !i.planned && (i.kind === "run" ? isRunKm(i.distanceKm) : i.kind === "other" || templates.some((t) => t.id === i.templateId)))
    .reverse()
    .filter((i, n, list) => list.findIndex((x) => x.kind === i.kind && x.title === i.title) === n)
    .slice(0, 3);

  function goTo(n: number) {
    setStep(n);
    setError("");
  }
  // A new duration and the latest free slot, but a time typed by hand stays
  function goToSchedule() {
    setFreeStart(null);
    if (manual) setManual({ from: manual.from, until: "" });
    goTo(3);
  }
  function repeat(i: SportItem) {
    setKind(i.kind);
    if (i.kind === "gym") setTemplateId(i.templateId);
    else if (i.kind === "other") setSport(i.title);
    else {
      setRunKind(RUN_KINDS.find(([k]) => k === i.runKind)?.[0] ?? "easy");
      setDistance(String(i.distanceKm).replace(".", ","));
      if (i.durationS && i.distanceKm) setPaceText(formatPace(i.durationS / i.distanceKm));
    }
    goToSchedule();
  }

  function save() {
    if (!scheduleOk) return;
    const whenText = `${shortDay(day)} · ${hhmm(start)}`;
    const options = {
      text: kind === "run" ? `Zaplanowano „${name}” · ${formatNumber(km ?? 0)} km · ${whenText}` : `Zaplanowano „${name}” · ${whenText}–${hhmm((start + durationMin) % 1440)}`,
      flush,
    };
    const shared = { date: day, start: hhmm(start), difficulty: null, note: "", showInCalendar: true };
    if (kind === "gym") {
      const end = start + durationMin;
      addGymPlan(
        { templateId: templateId ?? undefined, date: day, start: hhmm(start), end: hhmm(end % 1440), endDate: addDays(day, Math.floor(end / 1440)), showInCalendar: true },
        selected,
        start,
        durationMin,
        options,
      );
    } else if (kind === "run") {
      const input: RunInput = { ...shared, kind: runKind, distanceKm: km, durationS: null, plannedMin: durationMin, feeling: null };
      const problem = inputError(runInputSchema, input);
      if (problem) return setError(problem);
      addRun(input, profile.weightKg, options);
    } else {
      // The repeated sport may have left the list
      const k = sportKinds.find((x) => x.name === sport) ?? { name: sport, color: data.items.find((i) => i.title === sport)?.color ?? sportKinds[0].color, hasDistance: false, met: 5 };
      const input: ActivityInput = { ...shared, kind: k.name, color: k.color, hasDistance: k.hasDistance, done: false, distanceKm: null, durationS: durationMin * 60 };
      const problem = inputError(activityInputSchema, input);
      if (problem) return setError(problem);
      addActivity(input, k.met, profile.weightKg, options);
    }
    onClose();
  }

  // Dialog state in the address: the template editor gives it back together with the new template
  const backParams = new URLSearchParams({
    miesiac: data.month,
    plan: day,
    ...((manual || freeStart !== null) && start !== null && { od: hhmm(start) }),
    szablon: templateId ?? "pusty",
  }).toString();

  const showRun = kind === "run" && step === 2;
  return (
    <StepDialog
      kick="zaplanuj trening"
      step={step}
      of={3}
      title={step === 1 ? "Co planujesz?" : step === 3 ? "Kiedy?" : kind === "gym" ? "Który trening?" : kind === "run" ? "Jaki bieg?" : "Jaki sport?"}
      crumbs={[
        KINDS.find(([k]) => k === kind)?.[1] ?? "",
        kind === "gym" ? (selected?.name ?? "Bez szablonu") : kind === "run" ? `${runKind === "long" ? runTile[2] : runTile[1]}, ${distance.trim()} km` : sport,
      ].slice(0, step - 1)}
      error={error}
      pending={false}
      onStep={goTo}
      onClose={onClose}
      actions={
        <>
          {showRun && (
            <Button className={cn("px-4", MUTED_BUTTON)} aria-disabled={runError !== ""} onClick={() => runError === "" && goToSchedule()}>
              Dalej
            </Button>
          )}
          {step === 3 && kind === "gym" && day === today && onLogNow && (
            <Button
              variant="outline"
              className={BTN}
              onClick={() => {
                onClose();
                onLogNow(templateId ?? null);
              }}
            >
              Wpisz teraz
            </Button>
          )}
          {step === 3 && (
            <Button className={cn("px-4", MUTED_BUTTON)} aria-disabled={!scheduleOk} onClick={save}>
              {scheduleOk ? `Zaplanuj na ${shortDay(day)}, ${hhmm(start)}` : "Zaplanuj"}
            </Button>
          )}
        </>
      }
    >
      {step === 1 && (
        <>
          <ToggleGroup type="single" aria-label="Rodzaj treningu" value={kind ?? ""} spacing={2.5} className="grid w-full flex-none grid-cols-3">
            {KINDS.map(([k, title, description]) => (
              <ToggleGroupItem
                key={k}
                value={k}
                className={cn(TILE, "p-5 [&_b]:text-[15px]")}
                onClick={() => {
                  setKind(k);
                  goTo(2);
                }}
              >
                <SportIcon kind={k} color="#2f5fd0" size={18} className="mb-3.5 size-[38px] rounded-[8px]" />
                <b>{title}</b>
                <small>{description}</small>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {recent.length > 0 && (
            <>
              <span className={cn(LBL, "mt-2")}>Powtórz ostatni</span>
              <div className="flex flex-none flex-wrap gap-2">
                {recent.map((i) => (
                  <Button key={i.key} variant="outline" className={CHIP} onClick={() => repeat(i)}>
                    {`${i.title}${i.kind === "run" ? ` · ${formatNumber(i.distanceKm ?? 0)} km` : ""}`}
                  </Button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {step === 2 && kind === "gym" && (
        <div className="grid flex-none grid-cols-2 gap-2.5">
          <ToggleGroup type="single" aria-label="Szablon treningu" value={templateId === undefined ? "" : (templateId ?? "pusty")} spacing={2.5} className="contents">
            {[null, ...templates].map((t) => (
              <ToggleGroupItem
                key={t?.id ?? "pusty"}
                value={t?.id ?? "pusty"}
                className={TILE}
                onClick={() => {
                  setTemplateId(t?.id ?? null);
                  goToSchedule();
                }}
              >
                <b className="max-w-full truncate">{t?.name ?? "Bez szablonu"}</b>
                <small>{t ? `${t.items.length} ćw. · ~${estimateMinutes(t.items)} min` : "ćwiczenia wpiszesz na treningu"}</small>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {/* Alone in the last row it takes the full width */}
          <Link
            href={`/sport/szablony/nowy?${new URLSearchParams({ plan: backParams })}`}
            onClick={onClose}
            className={cn(TILE, "flex flex-row gap-2.5 border-dashed no-underline outline-none", templates.length % 2 === 1 && "col-span-2")}
          >
            <Plus aria-hidden="true" className="mt-0.5 size-4 flex-none text-[#52525b]" />
            <span className="flex flex-col">
              <b>Utwórz szablon</b> <small>po zapisaniu wrócisz tutaj</small>
            </span>
          </Link>
        </div>
      )}

      {step === 2 && kind === "other" && (
        <>
          <ToggleGroup type="single" aria-label="Sport" value={sport} spacing={2.5} className="grid w-full flex-none grid-cols-3">
            {sportKinds.map((k) => (
              <ToggleGroupItem
                key={k.name}
                value={k.name}
                className={TILE_ROW}
                onClick={() => {
                  setSport(k.name);
                  goToSchedule();
                }}
              >
                <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: k.color }} />
                <b>{k.name}</b>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <span className="text-xs text-muted-foreground">Brakuje sportu? Dodasz go w „Dodaj trening → Inny sport”.</span>
        </>
      )}

      {showRun && (
        <>
          <ToggleGroup type="single" aria-label="Rodzaj biegu" value={runKind} onValueChange={(v) => v && setRunKind(v as RunKind)} spacing={2.5} className="grid w-full flex-none grid-cols-4">
            {RUN_KINDS.map(([k, label]) => (
              <ToggleGroupItem key={k} value={k} className={TILE_ROW}>
                <b>{label}</b>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="mt-2 grid flex-none grid-cols-3 gap-2.5">
            <label className={FLD}>
              <span className={LBL}>Dystans</span>
              <span className="relative block">
                <Input className={cn(INPUT, "pr-9")} inputMode="decimal" autoComplete="off" value={distance} aria-invalid={!isRunKm(km)} onChange={(e) => setDistance(e.target.value)} />
                <i aria-hidden="true" className={INPUT_UNIT}>
                  km
                </i>
              </span>
            </label>
            <label className={FLD}>
              <span className={LBL}>Tempo</span>
              <span className="relative block">
                <Input className={cn(INPUT, "pr-11")} placeholder="m:ss" autoComplete="off" value={paceText} aria-invalid={!paceS} onChange={(e) => setPaceText(e.target.value)} />
                <i aria-hidden="true" className={INPUT_UNIT}>
                  /km
                </i>
              </span>
            </label>
            <div className={FLD}>
              <span className={LBL}>Wyjdzie</span>
              <b data-testid="estimated-time" className="font-mono text-lg leading-10 font-semibold tabular-nums">
                {runMin !== null ? durationLabel(runMin) : "—"}
              </b>
            </div>
          </div>
          {runError && (
            <p role="alert" className={FERR}>
              {runError}
            </p>
          )}
        </>
      )}

      {step === 3 && (
        <>
          <DayPicker
            value={day}
            onChange={(d) => {
              setDay(d);
              setFreeStart(null);
            }}
            today={today}
            weekStart={profile.weekStart}
            past={false}
            items={data.items.filter((i) => i.planned && sportStatus(i, { today, nowMin }) !== "missed")}
          />
          <span className={LBL}>Wolne w Kalendarzu</span>
          {slots.length > 0 ? (
            <ToggleGroup type="single" aria-label="Godzina" value={manual ? "" : String(suggestedStart)} spacing={2.5} className="grid w-full flex-none grid-cols-3">
              {slots.map((t) => (
                <ToggleGroupItem
                  key={t.label}
                  value={String(t.startMin)}
                  className={cn(TILE, "p-3.5 [&_b]:text-[15px]")}
                  onClick={() => {
                    setManual(null);
                    setFreeStart(t.startMin);
                  }}
                >
                  <small>{t.label}</small>
                  <b className="font-mono tabular-nums">{`${hhmm(t.startMin)}–${hhmm(t.startMin + workoutMin)}`}</b>
                  <small>{t.until === null ? "potem wolne" : `wolne do ${hhmm(t.until)}`}</small>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : (
            <span role="status" className={cn("text-[13px] text-muted-foreground", dayBusy === undefined && "min-h-[76px]")}>
              {dayBusy === undefined
                ? "Szukam wolnych godzin…"
                : dayBusy === null
                  ? "Nie udało się sprawdzić Kalendarza. Wpisz godzinę."
                  : "Tego dnia nie ma wolnego miejsca. Wybierz inny dzień albo wpisz godzinę."}
            </span>
          )}
          <div className="mt-0.5 flex flex-none items-center gap-2 text-[13px] text-muted-foreground">
            <span>albo wpisz</span>
            <Input
              aria-label="Od"
              className={cn(INPUT, "w-[84px]")}
              placeholder="gg:mm"
              autoComplete="off"
              value={from}
              aria-invalid={manual !== null && start === null}
              // Changing the start keeps the duration
              onChange={(e) => {
                const newStart = parseHour(e.target.value);
                const min = manual?.min;
                setManual({ from: e.target.value, ...(min && min > 0 ? { min, until: newStart === null ? untilText : hhmm((newStart + min) % 1440) } : { until: "" }) });
              }}
            />
            <span aria-hidden="true">–</span>
            <Input
              aria-label="Do"
              className={cn(INPUT, "w-[84px]")}
              placeholder="gg:mm"
              autoComplete="off"
              value={untilText}
              aria-invalid={manual !== null && !scheduleOk}
              onChange={(e) => {
                const end = parseHour(e.target.value);
                setManual({ from, until: e.target.value, min: end !== null && start !== null ? minutesTo(start, end) : null });
              }}
            />
            {scheduleOk && <span className="font-mono tabular-nums">{durationLabel(durationMin)}</span>}
          </div>
          {manual && !scheduleOk && (
            <p role="alert" className={FERR}>
              {start === null || durationMin === null ? "Podaj godzinę w formacie GG:MM." : "Koniec musi być po początku."}
            </p>
          )}
          {clash && <ClashNote item={clash} />}
        </>
      )}
    </StepDialog>
  );
}
