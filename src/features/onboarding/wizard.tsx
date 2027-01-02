"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";

import { Logo } from "@/components/brand/logo";
import type { IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import { Button } from "@/components/ui/button";
import { SignOutForm } from "@/features/auth/sign-out-form";
import { safeTimezone } from "@/lib/time/timezones";
import { cn } from "@/lib/utils";
import { saveOnboardingStep } from "./actions";
import { AssistantPanel, TonePanel } from "./assistant-panel";
import { LivePreview } from "./live-preview";
import { AI_STEP_NAME, answersOf, canContinue, EVENING, isAboutStep, NEEDED_BLOCKS, skipQuestion, STEP, stepParts, stepsFor, whenOptions, type OnboardingDraft, type Step } from "./model";
import { StepBar } from "./step-bar";
import { StepAbout } from "./steps/step-about";
import { StepDay } from "./steps/step-day";
import { StepGoals } from "./steps/step-goals";
import { StepHabit } from "./steps/step-habit";
import { StepSummary } from "./steps/step-summary";
import { StepTone } from "./steps/step-tone";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

// A redirect from the action (the end of onboarding, an expired session) rejects its promise, and Next itself changes
// the page: it is not a save error
const isRedirect = (e: unknown) => String((e as { digest?: unknown } | null)?.digest ?? "").startsWith("NEXT_REDIRECT");

// The step from the address /onboarding/N (null outside the wizard)
function stepFromPath(pathname: string | null): Step | null {
  const m = pathname?.match(/^\/onboarding\/([1-9])$/);
  return m ? (Number(m[1]) as Step) : null;
}

// Time zone, week start and clock from the browser; they can be changed in the settings
function browserSettings() {
  const { timeZone, hour12 } = new Intl.DateTimeFormat(navigator.language, { hour: "numeric" }).resolvedOptions();
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;
  return { timezone: safeTimezone(timeZone), week_start: firstDay === 7 ? ("sun" as const) : ("mon" as const), clock: hour12 ? ("12" as const) : ("24" as const) };
}

// The onboarding wizard. Steps change in the browser (window.history.pushState, Next keeps usePathname in sync) and are
// saved in the background one by one (the goals and the day; everything else at the end); the server renders the wizard only when entering the address or refreshing.
export function OnboardingWizard({
  step: serverStep,
  reached: serverReached,
  asksAbout = false,
  initialDraft,
  today: serverToday,
  nowMin: serverNowMin,
  savedDay = null,
  hasAiStep = false,
}: {
  step: Step;
  // The furthest saved step: the progress bar can go back up to it
  reached: Step;
  // The questions about the person and the summary
  asksAbout?: boolean;
  initialDraft: OnboardingDraft;
  // The server's clock in the profile's time zone (the same HTML at hydration); then the browser counts
  today: IsoDate;
  nowMin: number;
  // The day of the blocks saved before; null = none yet
  savedDay?: IsoDate | null;
  // The desktop app goes on to connecting the AI
  hasAiStep?: boolean;
}) {
  const pathStep = stepFromPath(usePathname());
  const [step, setStep] = React.useState<Step>(serverStep < serverReached ? serverStep : serverReached);
  const [reached, setReached] = React.useState<Step>(serverReached);
  // Back and Forward in the browser change the address: the step follows it
  const [lastPathStep, setLastPathStep] = React.useState(pathStep);
  if (pathStep !== lastPathStep) {
    setLastPathStep(pathStep);
    if (pathStep !== null && pathStep !== step) setStep(pathStep);
  }
  // A refresh loses what is not saved yet, so the wizard starts again from the first step that is not
  React.useEffect(() => {
    if (serverStep > serverReached) window.history.replaceState(null, "", `/onboarding/${serverReached}`);
    // Only on entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [draft, setDraft] = React.useState(initialDraft);
  // "Dalej" failed on this step: shows what is missing; any change clears it
  const [triedStep, setTriedStep] = React.useState<Step | null>(null);
  const [error, setError] = React.useState<{ step: Step; message: string } | null>(null);
  const [finishing, setFinishing] = React.useState(false);

  // The clock starts from the server, and after hydration uses the browser's time. The planned day (`day`) is decided
  // once, on entry or from the saved blocks, so that neither 20:00 nor midnight moves a finished plan.
  const dayFor = (today: IsoDate, nowMin: number) => savedDay ?? (nowMin >= EVENING ? addDays(today, 1) : today);
  const [clock, setClock] = React.useState({ today: serverToday, nowMin: serverNowMin, day: dayFor(serverToday, serverNowMin) });
  const late = clock.day > clock.today;
  React.useEffect(() => {
    const tick = (first: boolean) => {
      const d = new Date();
      const nowMin = d.getHours() * 60 + d.getMinutes();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` as IsoDate;
      setClock((c) => ({ today, nowMin, day: first ? dayFor(today, nowMin) : c.day }));
    };
    tick(true);
    const t = window.setInterval(() => tick(false), 30_000);
    return () => window.clearInterval(t);
    // savedDay is the state from entry; a later one (after saving the day) is the same day
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function change(d: OnboardingDraft) {
    setDraft(d);
    setTriedStep(null);
  }

  // Moves to a step without the server; the content scrolls to the top and its start gets the focus (a screen reader
  // announces the new step)
  const content = React.useRef<HTMLDivElement>(null);
  function goTo(n: Step) {
    setStep(n);
    setReached((r) => (n > r ? n : r));
    setTriedStep(null);
    window.history.pushState(null, "", `/onboarding/${n}`);
    content.current?.scrollTo?.({ top: 0 });
    content.current?.focus({ preventScroll: true });
  }

  // The goals and the day are saved in the background, one after another (blocks need the time zone saved with the goals). The
  // value of the chain: whether all saves so far succeeded. After an error later saves wait, and the user returns to
  // the step that was not saved.
  const queue = React.useRef<Promise<boolean>>(Promise.resolve(true));
  const failedStep = React.useRef<Step | null>(null);
  const redirected = React.useRef(false);
  const savedParts = (d: OnboardingDraft) => ({ [STEP.goals]: JSON.stringify([d.name, d.goals, d.sports]), [STEP.day]: JSON.stringify(d.blocks.map(({ title, category, start, end }) => [title, category, start, end])) });
  // What the database has: Back and Forward in the browser leave a step without saving it
  const saved = React.useRef(savedParts(initialDraft));
  function saveInBackground(stepToSave: typeof STEP.goals | typeof STEP.day) {
    const part = savedParts(draft)[stepToSave];
    const payload =
      stepToSave === STEP.goals
        ? { display_name: draft.name, goals: draft.goals, sports: draft.sports, ...browserSettings() }
        : { date: clock.day, blocks: draft.blocks.map(({ title, category, start, end }) => ({ title, category, start, end })) };
    // "Dalej" again from the step that failed to save (or an earlier one) starts the chain over
    if (failedStep.current !== null && stepToSave <= failedStep.current) {
      failedStep.current = null;
      queue.current = Promise.resolve(true);
    }
    queue.current = queue.current.then(async (okSoFar) => {
      if (!okSoFar) return false;
      const result = await saveOnboardingStep(stepToSave === STEP.goals ? 1 : 2, payload).catch((e) =>
        isRedirect(e) ? null : { ok: false as const, message: SAVE_ERROR },
      );
      if (result === null) {
        redirected.current = true;
        return false;
      }
      if (result.ok) {
        saved.current[stepToSave] = part;
        return true;
      }
      failedStep.current = stepToSave;
      setError({ step: stepToSave, message: result.message });
      setStep(stepToSave);
      window.history.pushState(null, "", `/onboarding/${stepToSave}`);
      return false;
    });
  }

  // The last step waits for the background saves, then saves the rest and ends onboarding (the action redirects to /dzis)
  const inProgress = React.useRef(false);
  async function finish() {
    if (inProgress.current) return;
    const habit = draft.habit.trim();
    const when = whenOptions(draft.blocks).find((w) => w.key === draft.when);
    if (!canContinue(STEP.goals, draft)) {
      goTo(STEP.goals);
      setTriedStep(STEP.goals);
      return;
    }
    // The block that the habit follows was removed later
    if (habit && !when) {
      goTo(STEP.habit);
      setTriedStep(STEP.habit);
      return;
    }
    inProgress.current = true;
    setFinishing(true);
    setError(null);
    if (await queue.current) {
      for (const part of [STEP.goals, STEP.day] as const) if (saved.current[part] !== savedParts(draft)[part]) saveInBackground(part);
    }
    if (await queue.current) {
      try {
        const result = await saveOnboardingStep(3, {
          habit: when && habit ? { name: habit, time: when.time, frequency: draft.frequency } : null,
          tone: draft.tone,
          ...(asksAbout && { about: answersOf(draft.about) }),
        });
        // A successful save redirects: the button stays disabled until the page changes
        if (result.ok) return;
        setError({ step, message: result.message });
      } catch (e) {
        if (isRedirect(e)) return;
        setError({ step, message: SAVE_ERROR });
      }
    } else if (redirected.current) {
      return;
    } else if (failedStep.current !== null) {
      // An earlier step was not saved, and the user moved on with the progress bar
      setError({ step: failedStep.current, message: SAVE_ERROR });
      goTo(failedStep.current);
    }
    inProgress.current = false;
    setFinishing(false);
  }

  // Props from the server are only the initial state. After every action (a background save) Next refreshes the route
  // and passes a fresh draft and the step from the time of the save: taking them over would erase choices and move the
  // wizard back. The step follows the address (a server redirect changes it too), and from the server comes only a
  // further reached step.
  const [previousReached, setPreviousReached] = React.useState(serverReached);
  if (previousReached !== serverReached) {
    setPreviousReached(serverReached);
    if (serverReached > reached) setReached(serverReached);
  }

  // Next (cacheComponents) hides the route in <Activity> and restores its state. Hiding clears the transient state, so
  // that the buttons are not stuck disabled on return after a successful save
  React.useLayoutEffect(() => {
    return () => {
      inProgress.current = false;
      setFinishing(false);
      setError(null);
    };
  }, []);

  // Leaving the goals or the day by any button saves them: the next steps and the end read them from the database
  function leaveTo(target: Step) {
    setError(null);
    if (step === STEP.goals || step === STEP.day) {
      if (step === STEP.goals && !ready) return setTriedStep(step);
      // An earlier step waits for a fix: saving this one would not start anyway
      if (failedStep.current !== null && step > failedStep.current) {
        setError({ step: failedStep.current, message: SAVE_ERROR });
        goTo(failedStep.current);
        return;
      }
      saveInBackground(step);
    }
    goTo(target);
  }

  const steps = stepsFor(asksAbout);
  const index = steps.indexOf(step);
  const isLast = index === steps.length - 1;
  const ready = canContinue(step, draft);
  function next() {
    if (finishing) return;
    if (!ready) setTriedStep(step);
    else if (isLast) void finish();
    else leaveTo(steps[index + 1]);
  }
  function skip() {
    if (isAboutStep(step)) setDraft({ ...draft, about: skipQuestion(draft.about, step) });
    if (step === STEP.habit) setDraft({ ...draft, habit: "", when: null });
    leaveTo(steps[index + 1]);
  }
  const parts = stepParts(asksAbout, late);

  // Enter outside fields and buttons works like "Dalej" (⏎ on the button)
  const nextRef = React.useRef(next);
  React.useEffect(() => {
    nextRef.current = next;
  });
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // The own block field handles Enter itself (defaultPrevented)
      if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || e.repeat) return;
      if (target === document.body || target === content.current || target instanceof HTMLInputElement) nextRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const missingBlocks = NEEDED_BLOCKS - draft.blocks.length;
  const hint =
    step === STEP.day && missingBlocks > 0
      ? draft.blocks.length === 0
        ? `Ułóż ${NEEDED_BLOCKS} bloki`
        : "Jeszcze 1 blok"
      : step === STEP.habit && !ready && triedStep === STEP.habit
        ? draft.habit.trim()
          ? "Wybierz, kiedy"
          : "Wybierz nawyk"
        : step === STEP.dream && !ready && triedStep === STEP.dream
          ? "Wpisz też marzenie"
          : null;
  const message = error?.step === step ? error.message : null;

  return (
    <div className="grid h-dvh min-h-[600px] w-full flex-none grid-cols-[660px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden bg-white text-sm leading-5 text-[#18181b] max-[1100px]:grid-cols-1">
      <main id="tresc" className="flex min-h-0 flex-col gap-5 border-r border-black/[.07] px-11 py-6">
        <div className="flex h-8 flex-none items-center justify-between">
          <Logo size={26} withWordmark />
          <SignOutForm>
            <Button type="submit" variant="ghost" size="sm" className="h-8 px-3 text-[13px]">
              Wyloguj
            </Button>
          </SignOutForm>
        </div>

        <StepBar
          names={[...parts.map((part) => part.name), ...(hasAiStep ? [AI_STEP_NAME] : [])]}
          current={parts.findIndex((part) => step >= part.from && step <= part.to) + 1}
          onSelect={(n) => {
            const part = parts[n - 1];
            return !part || part.from > reached || (step >= part.from && step <= part.to) || finishing ? null : () => leaveTo(part.from);
          }}
        />

        <div ref={content} tabIndex={-1} className="-mx-2 flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto px-2 py-1 outline-none [scrollbar-width:thin]">
          <div key={step} inert={finishing} className="animate-[rh-rise_.45s_cubic-bezier(.16,1,.3,1)_both] motion-reduce:animate-none">
            {step === STEP.goals && <StepGoals draft={draft} onChange={change} tried={triedStep === step} />}
            {isAboutStep(step) && <StepAbout step={step} about={draft.about} onChange={(about) => change({ ...draft, about })} />}
            {step === STEP.day && <StepDay draft={draft} onChange={change} nowMin={clock.nowMin} late={late} />}
            {step === STEP.habit && <StepHabit draft={draft} onChange={change} />}
            {step === STEP.tone && <StepTone tone={draft.tone} onChange={(tone) => change({ ...draft, tone })} hasAiStep={hasAiStep} />}
            {step === STEP.summary && <StepSummary draft={draft} onChange={change} goTo={goTo} />}
          </div>
        </div>

        <div data-testid="wizard-footer" className="flex flex-none flex-wrap items-center gap-2 border-t border-black/[.07] pt-4">
          {message && (
            <p role="alert" className="m-0 basis-full text-[13px] text-[#b42318]">
              {message}
            </p>
          )}
          {index > 0 && (
            <Button variant="ghost" disabled={finishing} onClick={() => leaveTo(steps[index - 1])} className="h-9">
              <ArrowLeft size={14} aria-hidden="true" />
              Wstecz
            </Button>
          )}
          <span className="flex-1" />
          {hint && (
            <span role="status" className={cn("text-[13px] whitespace-nowrap text-[#52525b]", triedStep === step && "text-[#b42318]")}>
              {hint}
            </span>
          )}
          {index > 0 && step < STEP.tone && (
            <Button variant="ghost" disabled={finishing} onClick={skip} className="h-9">
              Pomiń na razie
            </Button>
          )}
          <Button
            aria-disabled={!ready || finishing}
            onClick={(e) => {
              // The second click of a double click would already hit the button of the next step
              if (e.detail <= 1) next();
            }}
            className="h-9 rounded-[6px] aria-disabled:cursor-default aria-disabled:border-[#ececef] aria-disabled:bg-[#fafafa] aria-disabled:text-[#6b6b73]"
          >
            {step === STEP.summary ? (hasAiStep ? "Zapisz i dalej" : "Zapisz i zacznij dzień") : isLast && !hasAiStep ? "Zacznij dzień" : "Dalej"}
            <span aria-hidden="true" className="grid h-5 min-w-5 place-items-center rounded-[4px] bg-white/[.14] px-1 font-mono text-xs text-white/80">
              ⏎
            </span>
          </Button>
        </div>
      </main>

      {step === STEP.tone ? (
        <TonePanel draft={draft} />
      ) : isAboutStep(step) || step === STEP.summary ? (
        <AssistantPanel step={step} draft={draft} />
      ) : (
        <LivePreview draft={draft} step={step} today={clock.today} nowMin={clock.nowMin} late={late} />
      )}
    </div>
  );
}
