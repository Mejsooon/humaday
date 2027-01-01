"use client";

import { useState, type KeyboardEvent } from "react";

import type { IsoDate } from "@/components/controls/calendar-math";
import { StepDialog } from "@/components/step-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays } from "@/features/calendar/view-range";
import { hhmm, parseHour } from "@/features/sport/model";
import { LBL as LABEL, FERR, FLD, SEG as SEGMENT, STEP, INPUT, SportDialog } from "@/features/sport/sport-dialog";
import { shortDay } from "@/features/sport/week-model";
import { CHIP } from "@/features/today/move-dialog";
import { formatClockTime } from "@/lib/time/timezones";
import { cn } from "@/lib/utils";
import { saveSleep } from "./habit-saves";
import { FEELINGS, nightMinutes, nightTitle, SLEEP_TAGS, sleepMinutes, type NightTime, type SleepLog, TAG_LABELS } from "./sleep";
import { formatDuration } from "./text";

// In Habits the design shortens Monday to "pn.", in Sport to "pon."
const nightShort = (d: IsoDate) => shortDay(d).replace("pon.", "pn.");
// The texts of the fields; both hours are empty for a night saved only with its length
type Entry = Pick<SleepLog, "feeling" | "tags" | "note" | "wakeups"> & {
  sleptAt: string;
  wokeAt: string;
  // The text of the length field; null = the night is entered with hours
  length: string | null;
};
// wakeups null = an old entry without their number: 0 shows, but saving does not make it up
const NEW_ENTRY: Entry = { sleptAt: "23:30", wokeAt: "07:00", length: null, feeling: null, tags: [], note: null, wakeups: 0 };
const CIRCUMFERENCE = 2 * Math.PI * 46;
const QUARTER = "rounded-[8px] border-[#e4e4e7] px-0 text-xs font-normal text-[#52525b] shadow-none hover:bg-[#f4f4f5]";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The wake-up day; one older than the last three nights gets a fourth button
  date: IsoDate;
  // All known entries: the dialog starts with the entry of this day (if any) and loads another one when the night
  // changes
  logs: SleepLog[];
  goalMin: number;
  clock: "24" | "12";
  today: IsoDate;
};

export function SleepDialog({ open, ...props }: Props) {
  // The form mounts only when the dialog opens, so every opening starts with fresh values
  return open ? <SleepForm {...props} /> : null;
}

function SleepForm({ onOpenChange, date: initialDate, logs, goalMin, clock, today }: Omit<Props, "open">) {
  const [date, setDate] = useState(initialDate);
  const savedEntry = logs.find((l) => l.date === date);
  // Unsaved changes per night, as long as the dialog is open
  const [drafts, setDrafts] = useState<Partial<Record<IsoDate, Entry>>>({});
  const entry: Entry = drafts[date] ?? (savedEntry ? { ...savedEntry, sleptAt: savedEntry.sleptAt ?? "", wokeAt: savedEntry.wokeAt ?? "", length: savedEntry.minutes === null ? null : formatDuration(savedEntry.minutes) } : NEW_ENTRY);
  const { sleptAt, wokeAt, length, feeling, tags, wakeups, note } = entry;
  const change = (patch: Partial<Entry>) => setDrafts((s) => ({ ...s, [date]: { ...entry, ...patch } }));
  // A time error is announced only after an attempt to save, not while typing
  const [tried, setTried] = useState(false);
  // A new entry is added in two steps, an edit is one dialog. The night chosen inside does not change the dialog.
  const [isEdit] = useState(savedEntry !== undefined);
  const [step, setStep] = useState(1);

  // Every night shows its draft or its saved entry. Between nights without an entry the entered values move along (a
  // correction of a wrongly chosen night), unless the new night has its own draft.
  function changeDate(newDate: IsoDate) {
    const draft = drafts[date];
    if (draft && !savedEntry && !drafts[newDate] && !logs.some((l) => l.date === newDate)) setDrafts({ ...drafts, [newDate]: draft });
    setDate(newDate);
    setTried(false);
  }

  const nights = [today, addDays(today, -1), addDays(today, -2)];
  if (!nights.includes(initialDate)) nights.push(initialDate);

  const sleptMin = parseHour(sleptAt);
  const wokeMin = parseHour(wokeAt);
  // 0:00 is not a length
  const lengthMin = length === null ? null : parseHour(length) || null;
  const minutes = length !== null ? lengthMin : sleptMin !== null && wokeMin !== null ? sleepMinutes(hhmm(sleptMin), hhmm(wokeMin)) : null;
  const missingMinutes = goalMin - (minutes ?? 0);
  const timeError =
    minutes !== null
      ? ""
      : length !== null
        ? "Wpisz długość snu, np. 7:00."
      : sleptMin === null || wokeMin === null
        ? "Wpisz godziny w formacie GG:MM, np. 23:30."
        : "Godziny zaśnięcia i pobudki muszą się różnić.";

  // The last 7 nights up to today, and for an older night up to it; this night takes its value from the dialog
  const lastNight = nights.indexOf(date) < 3 ? today : date;
  const lastNights = [6, 5, 4, 3, 2, 1, 0].map((n) => {
    const d = addDays(lastNight, -n);
    const l = logs.find((x) => x.date === d);
    return { d, m: d === date ? minutes : l ? nightMinutes(l) : null };
  });

  // Around midnight for an hour; a length stops at its ends
  const shiftHour = (min: number, by: number) => hhmm((min + by + 1440) % 1440);
  const shiftLength = (min: number, by: number) => (min + by > 0 && min + by < 1440 ? formatDuration(min + by) : null);
  const fields =
    length === null
      ? [
          { label: "Zaśnięcie", text: sleptAt, min: sleptMin, set: (t: string) => change({ sleptAt: t }), shift: shiftHour, less: "wcześniej", more: "później", placeholder: "gg:mm" },
          { label: "Pobudka", text: wokeAt, min: wokeMin, set: (t: string) => change({ wokeAt: t }), shift: shiftHour, less: "wcześniej", more: "później", placeholder: "gg:mm" },
        ]
      : [{ label: "Ile trwał sen", text: length, min: lengthMin, set: (t: string) => change({ length: t }), shift: shiftLength, less: "mniej", more: "więcej", placeholder: "g:mm" }];

  const focusBadTime = () => document.getElementById(`sleep-${length !== null ? "Ile trwał sen" : sleptMin === null ? "Zaśnięcie" : "Pobudka"}`)?.focus();
  function next() {
    setTried(true);
    if (minutes === null) return focusBadTime();
    setStep(2);
  }
  // Enter in a field goes on like the button on the right
  const enter = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (step === 1) next();
    else save();
  };

  function save() {
    setTried(true);
    const time: NightTime | null =
      lengthMin !== null
        ? { sleptAt: null, wokeAt: null, minutes: lengthMin }
        : sleptMin !== null && wokeMin !== null
          ? { sleptAt: hhmm(sleptMin), wokeAt: hhmm(wokeMin), minutes: null }
          : null;
    if (time === null || minutes === null) return focusBadTime();
    saveSleep(
      savedEntry ?? null,
      { date, ...time, feeling, tags, note: note?.trim() ? note : null, wakeups },
      `Zapisano sen: ${formatDuration(minutes)} h, ${nightShort(date)}`,
    );
    onOpenChange(false);
  }

  const hoursFields = (
    <>
      <div className={cn(FLD, "flex-none")}>
        <span className={LABEL}>Noc</span>
        <ToggleGroup type="single" variant="outline" aria-label="Dzień pobudki" value={date} onValueChange={(v) => v && changeDate(v)}>
          {nights.map((d) => (
            <ToggleGroupItem key={d} value={d} className={SEGMENT}>
              {`${d === today ? "dziś, " : ""}${nightShort(d)}`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Co wpisujesz"
        className="flex-none"
        value={length === null ? "hours" : "length"}
        onValueChange={(v) => {
          if (!v) return;
          setTried(false);
          change({ length: v === "hours" ? null : formatDuration(minutes ?? 420) });
        }}
      >
        <ToggleGroupItem value="hours" className={SEGMENT}>
          Godziny
        </ToggleGroupItem>
        <ToggleGroupItem value="length" className={SEGMENT}>
          Sama długość
        </ToggleGroupItem>
      </ToggleGroup>

      <div className="grid flex-none grid-cols-[minmax(0,1fr)_112px] items-center gap-6">
        <div className="flex flex-col gap-4">
          {fields.map((field) => (
            <div key={field.label} className={FLD}>
              <span className={LABEL}>
                {field.label}
                {clock === "12" && length === null && field.min !== null && (
                  <span className="ml-2 tracking-normal text-[#52525b]">{formatClockTime(Math.floor(field.min / 60), field.min % 60, clock)}</span>
                )}
              </span>
              <span className="grid grid-cols-[52px_minmax(0,1fr)_52px] items-center gap-2">
                <Button
                  variant="outline"
                  className={QUARTER}
                  aria-label={`${field.label}: 15 minut ${field.less}`}
                  disabled={field.min === null || field.shift(field.min, -15) === null}
                  onClick={() => field.min !== null && field.set(field.shift(field.min, -15) ?? field.text)}
                >
                  −15
                </Button>
                <Input
                  id={`sleep-${field.label}`}
                  aria-label={field.label}
                  className={cn(INPUT, "text-center font-sans text-[15px] font-semibold")}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  value={field.text}
                  aria-invalid={field.min === null}
                  onChange={(e) => {
                    setTried(false);
                    field.set(e.target.value);
                  }}
                />
                <Button
                  variant="outline"
                  className={QUARTER}
                  aria-label={`${field.label}: 15 minut ${field.more}`}
                  disabled={field.min === null || field.shift(field.min, 15) === null}
                  onClick={() => field.min !== null && field.set(field.shift(field.min, 15) ?? field.text)}
                >
                  +15
                </Button>
              </span>
            </div>
          ))}
          {timeError && (
            // A new element after an attempt, because a screen reader announces an alert only when it is inserted
            <span key={tried ? "alert" : "hint"} role={tried ? "alert" : undefined} className={FERR}>
              {timeError}
            </span>
          )}
        </div>
        <div className="relative size-28">
          <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
            <circle cx="56" cy="56" r="46" fill="none" stroke="#eef2ef" strokeWidth="10" />
            {minutes !== null && (
              <circle
                className="transition-[stroke-dasharray,stroke] duration-[800ms] ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none"
                cx="56"
                cy="56"
                r="46"
                fill="none"
                stroke={missingMinutes <= 0 ? "#3f7350" : missingMinutes <= 60 ? "#6b9a78" : "#d0a93c"}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${Math.min(1, minutes / goalMin) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                transform="rotate(-90 56 56)"
              />
            )}
          </svg>
          <div role="group" aria-label="Czas snu" className="absolute inset-0 grid place-content-center text-center">
            <b className="font-mono text-[22px] leading-[26px] font-semibold tabular-nums">{minutes === null ? "—" : formatDuration(minutes)}</b>
            <span className="text-xs leading-[14px] text-muted-foreground">{`z ${formatDuration(goalMin)}`}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-none items-end justify-between gap-4 rounded-[12px] border border-[#f0f0f2] bg-[#fafafa] px-[18px] py-4">
        <div
          role="img"
          aria-label={`Ostatnie 7 nocy: ${lastNights.map((n) => `${nightShort(n.d)} ${n.m === null ? "brak wpisu" : `${formatDuration(n.m)} h`}`).join(", ")}`}
          className="grid h-16 max-w-[300px] flex-1 grid-cols-7 items-end gap-2"
        >
          {lastNights.map((n) => (
            <span key={n.d} className="flex h-full flex-col items-center justify-end gap-[3px]">
              <i
                className="block w-full rounded-t-[4px] rounded-b-[2px] transition-[height] duration-[400ms] ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none"
                style={{
                  height: n.m === null ? 2 : `${Math.min(100, Math.round((n.m / 600) * 100))}%`,
                  background: n.m === null ? "#e4e4e7" : n.d === date ? "#2f5239" : n.m < goalMin - 30 ? "#ecdcab" : "#c9dccd",
                }}
              />
              <span className="text-xs leading-3 text-muted-foreground">{Number(n.d.slice(8))}</span>
            </span>
          ))}
        </div>
        <span
          className={cn(
            "inline-flex h-6 items-center rounded-[6px] px-[9px] text-xs font-medium whitespace-nowrap",
            minutes === null ? "bg-[#f4f4f5] text-[#52525b]" : missingMinutes > 0 ? "bg-[#fdf4d7] text-[#7a5a06]" : "bg-[#ecf5ee] text-[#2f5239]",
          )}
        >
          {minutes === null
            ? length === null
              ? "uzupełnij godziny"
              : "uzupełnij długość"
            : missingMinutes > 0
              ? `${formatDuration(missingMinutes)} h do celu`
              : `cel ${goalMin % 60 === 0 ? goalMin / 60 : formatDuration(goalMin)} h osiągnięty`}
        </span>
      </div>
    </>
  );
  const feelingFields = (
    <>
      <div className={cn(FLD, "flex-none")}>
        <span className={LABEL}>Samopoczucie po pobudce</span>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Samopoczucie"
          // A second click clears the choice: the feeling is optional
          value={feeling === null ? "" : String(feeling)}
          onValueChange={(v) => change({ feeling: v ? Number(v) : null })}
          className="grid w-full grid-cols-5"
        >
          {FEELINGS.map((label, i) => (
            <ToggleGroupItem key={label} value={String(i + 1)} className={cn(SEGMENT, "h-[54px] w-full flex-col gap-0 px-1.5 text-xs leading-[14px]")}>
              <b className="font-mono text-sm leading-4 font-semibold tabular-nums">{i + 1}</b> {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="grid flex-none grid-cols-[1fr_150px] gap-4">
        <div className={FLD}>
          <span className={LABEL}>
            Co mogło wpłynąć <span className="text-[#52525b]">kilka naraz</span>
          </span>
          <ToggleGroup type="multiple" aria-label="Co mogło wpłynąć" value={tags} onValueChange={(v) => change({ tags: v })} spacing={2} className="flex-wrap">
            {SLEEP_TAGS.map((tag) => (
              <ToggleGroupItem key={tag} value={tag} className={CHIP}>
                {TAG_LABELS[tag]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className={FLD}>
          <span className={LABEL}>Pobudki w nocy</span>
          <div role="group" aria-label="Pobudki w nocy" className="flex items-center gap-2.5">
            <Button variant="outline" aria-label="Mniej" className={STEP} onClick={() => change({ wakeups: Math.max(0, (wakeups ?? 0) - 1) })}>
              −
            </Button>
            <b aria-live="polite" className="min-w-[18px] text-center font-mono text-base font-semibold tabular-nums">
              {wakeups ?? 0}
            </b>
            <Button variant="outline" aria-label="Więcej" className={STEP} onClick={() => change({ wakeups: Math.min(9, (wakeups ?? 0) + 1) })}>
              +
            </Button>
          </div>
        </div>
      </div>

      <label className={cn(FLD, "flex-none")}>
        <span className={LABEL}>
          Notatka <span className="text-[#52525b]">opcjonalnie</span>
        </span>
        <Input
          className={cn(INPUT, "font-sans")}
          placeholder="np. sąsiedzi, późna kawa, sen o egzaminie"
          autoComplete="off"
          maxLength={1000}
          value={note ?? ""}
          onChange={(e) => change({ note: e.target.value })}
        />
      </label>
    </>
  );
  const saveLabel = savedEntry ? "Zapisz zmiany" : "Zapisz sen";
  const clockText = (min: number) => formatClockTime(Math.floor(min / 60), min % 60, clock);

  if (!isEdit)
    return (
      <StepDialog
        kick="wpis snu"
        step={step}
        of={2}
        title={step === 2 ? "Jak się spało?" : length === null ? "Od której do której?" : "Ile trwał sen?"}
        sub={savedEntry ? "Ta noc ma już wpis, więc go zmienisz." : undefined}
        crumbs={step === 2 && minutes !== null ? [`${length === null && sleptMin !== null && wokeMin !== null ? `${clockText(sleptMin)}–${clockText(wokeMin)}, ` : ""}${formatDuration(minutes)} h`] : []}
        pending={false}
        onStep={(n) => {
          setTried(false);
          setStep(n);
        }}
        onClose={() => onOpenChange(false)}
        actions={
          <Button className="px-4" onClick={() => (step === 1 ? next() : save())}>
            {step === 1 ? "Dalej" : saveLabel}
          </Button>
        }
      >
        {/* The feeling is optional, so in the second step focus stays off its buttons: Enter would choose one */}
        <div className="flex flex-col gap-[18px] outline-none" onKeyDown={enter} {...(step === 2 && { tabIndex: -1, "data-step-focus": "" })}>
          {step === 1 ? hoursFields : feelingFields}
        </div>
      </StepDialog>
    );

  return (
    <SportDialog
      title={savedEntry ? "Edytuj wpis snu" : "Wpis snu"}
      description={`${nightTitle(date)}${savedEntry ? " · zapisane wcześniej" : ""}`}
      onClose={() => onOpenChange(false)}
      info={<span className="mr-auto text-xs text-[#52525b]">Zapis trafi do wykresu snu</span>}
      actions={
        <Button className="px-4" onClick={save}>
          {saveLabel}
        </Button>
      }
    >
      {hoursFields}
      {feelingFields}
    </SportDialog>
  );
}
