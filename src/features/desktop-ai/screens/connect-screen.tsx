"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { ArrowLeft, Check, ExternalLink } from "lucide-react";

import { AssistantScene, SCENE_COLORS, type AssistantTarget } from "@/components/brand/assistant/assistant-scene";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { SignOutForm } from "@/features/auth/sign-out-form";
import type { ConnectModule } from "@/features/mcp/consent";
import { AI_STEP_NAME, stepParts } from "@/features/onboarding/model";
import { StepBar } from "@/features/onboarding/step-bar";
import type { AiBridge } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { connectProgram } from "../connect-action";
import { PROGRAM_HOME, SETTINGS_HREF } from "../program-host";
import { ACCESS_FORM, AccessForm, type Access } from "./access-form";
import { CLAUDE, type AiInfo } from "./ai-info";
import { AiTile } from "./ai-tile";
import { useAiBridgeOrLeave } from "./use-ai-bridge";

export type ConnectData = { connected: boolean; isAdult: boolean; modules: ConnectModule[]; asksAbout: boolean } & Omit<Access, "agreed">;
type Step = "pick" | "age" | "under" | "wait" | "missing" | "offline" | "failed" | "signed-out" | "access" | "done";

const TROUBLE: AssistantTarget = { color: SCENE_COLORS.peach, pose: "think" };
const ASSISTANT: Record<Step, AssistantTarget> = {
  pick: { color: SCENE_COLORS.blue },
  age: { color: SCENE_COLORS.purple },
  under: { color: SCENE_COLORS.red, pose: "sad" },
  wait: { color: SCENE_COLORS.purple, pose: "think" },
  missing: TROUBLE,
  offline: TROUBLE,
  failed: TROUBLE,
  "signed-out": TROUBLE,
  access: { color: SCENE_COLORS.yellow },
  done: { color: SCENE_COLORS.green, pose: "happy" },
};

const HELP = "m-0 text-[12.5px] leading-[18px] text-[#62626a]";
// Where the person has come from, and goes back to
const START = "/dzis";
const FROM = { start: { back: "Zacznij dzień", href: START, done: "Zacznij rozmowę" }, assistant: { back: "Wróć do Asystenta", href: PROGRAM_HOME, done: "Zacznij rozmowę" }, settings: { back: "Wróć do Ustawień", href: SETTINGS_HREF, done: "Wróć do Ustawień" } };
export type From = keyof typeof FROM;
const AGAIN = "Sprawdź ponownie";
const MAIN = "disabled:border-[#e4e4e7] disabled:bg-[#f4f4f5] disabled:text-[#6b6b73] disabled:opacity-100";

export function ConnectScreen({ data, from = "assistant" }: { data: ConnectData; from?: From }) {
  const bridge = useAiBridgeOrLeave();
  // <Activity> keeps the left screen, and the next visit has to start from the beginning
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return bridge && <Connect key={visit} from={from} data={data} bridge={bridge} ai={CLAUDE} />;
}

function Connect({ data, from, bridge, ai }: { data: ConnectData; from: From; bridge: AiBridge; ai: AiInfo }) {
  const router = useRouter();
  const home = FROM[from];
  const isStart = from === "start";
  // "ready": the AI answers. Read with the data of now, which may be newer than those the check began with
  const [found, setStep] = useState<Step | "ready">(isStart ? "pick" : data.isAdult ? "wait" : "age");
  const step = found !== "ready" ? found : data.connected && data.isAdult ? "done" : "access";
  const [isAdult, setIsAdult] = useState<boolean | null>(null);
  const [isFound, setIsFound] = useState(false);
  const [access, setAccess] = useState<Access>({ read: data.read, change: data.change, agreed: false, about: data.about });
  const [error, setError] = useState("");
  const [saving, startSaving] = useTransition();
  // A result of an earlier try, or one that comes after leaving, changes nothing
  const tries = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const shownStep = useRef(step);

  async function look() {
    const current = ++tries.current;
    const isLate = () => tries.current !== current;
    let state = await bridge.check(ai.key).catch(() => "failed" as const);
    if (isLate()) return;
    if (state === "signed-out") {
      setIsFound(true);
      state = await bridge.signIn(ai.key).catch(() => "failed" as const);
      if (isLate()) return;
    }
    // A used up limit says that the person is signed in
    setStep(state === "ready" || state === "limit" ? "ready" : state);
  }
  function start() {
    setIsFound(false);
    setStep("wait");
    void look();
  }

  useEffect(() => {
    // With an adult the first step is already the wait, and the start screens ask first
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sets the state only after the program has answered
    if (data.isAdult && !isStart) void look();
    return () => {
      tries.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on entering the screen
  }, []);
  // The button that was pressed is gone
  useEffect(() => {
    if (shownStep.current !== step) bodyRef.current?.focus();
    shownStep.current = step;
  }, [step]);

  function connect() {
    setError("");
    startSaving(async () => {
      try {
        const result = await connectProgram({ read: access.read, change: access.change, health: access.agreed, about: access.about, adult: true });
        if (!result.ok) return setError(result.message);
        setStep("done");
        // The conversation screen may still remember that nothing is connected
        router.refresh();
      } catch (e) {
        unstable_rethrow(e);
        setError("Nie udało się połączyć. Spróbuj ponownie.");
      }
    });
  }

  const names = (keys: string[]) => data.modules.filter(({ key }) => keys.includes(key)).map(({ label }) => label).join(", ") || "nic";
  const problem = {
    offline: { title: "Brak internetu", text: `Bez sieci nie połączę się z ${ai.program}. Sprawdź internet i spróbuj jeszcze raz.` },
    failed: { title: `Nie udało się połączyć z ${ai.program}`, text: "Spróbuj jeszcze raz za chwilę. Jeśli to nie pomoże, uruchom program ponownie." },
    "signed-out": { title: "Logowanie nie zostało dokończone", text: `Zaloguj się w przeglądarce swoim kontem ${ai.name}. Przycisk niżej otworzy ją jeszcze raz.` },
  };

  const screens: Record<Step, ReactNode> = {
    pick: (
      <>
        <Head title="Połącz AI, którego używasz">Zapytasz o swój dzień i zmienisz go w rozmowie, bez wychodzenia z programu.</Head>
        <div role="radiogroup" aria-label="AI do połączenia">
          <label className="flex cursor-pointer items-center gap-3.5 rounded-lg border border-brand bg-white p-4 shadow-[0_0_0_1px_var(--brand)] has-focus-visible:shadow-focus">
            <input type="radio" name="ai" checked readOnly className="sr-only" />
            <AiTile ai={ai} />
            <span className="min-w-0 flex-1">
              <b className="block font-medium">{ai.name}</b>
              <small className="block text-[13px] leading-[18px] text-[#52525b]">{ai.plan}</small>
            </span>
            <i aria-hidden="true" className="size-4 flex-none rounded-full border-[5px] border-brand bg-white" />
          </label>
        </div>
        <Rules
          rows={[
            ["AI działa na Twoim koncie", "Pytania liczą się w Twoim planie. Humaday nic za nie nie pobiera."],
            ["Ty wybierasz dane", "Zaraz zaznaczysz, co AI może czytać, a co też zmieniać."],
            ["AI nie jest konieczne", "Wszystko w Humaday zrobisz też ręcznie."],
          ]}
        />
      </>
    ),
    age: (
      <>
        <Head title="Ile masz lat?">{`${ai.name} jest od 18 lat. To zasada firmy ${ai.company}.`}</Head>
        <div role="radiogroup" aria-label="Ile masz lat?" className="grid gap-2.5">
          {[true, false].map((adult) => (
            <label key={String(adult)} className="flex cursor-pointer items-center gap-3.5 rounded-lg border border-input bg-white p-4 font-medium shadow-[0_1px_2px_rgba(0,0,0,.04)] has-checked:border-brand has-checked:shadow-[0_0_0_1px_var(--brand)] has-focus-visible:shadow-focus">
              <input type="radio" name="age" checked={isAdult === adult} onChange={() => setIsAdult(adult)} className="peer sr-only" />
              <span className="flex-1">{adult ? "18 lat albo więcej" : "16 albo 17 lat"}</span>
              <i aria-hidden="true" className="size-4 flex-none rounded-full border border-[#8a8a92] bg-white peer-checked:border-[5px] peer-checked:border-brand" />
            </label>
          ))}
        </div>
        <p className={HELP}>Pytamy raz.</p>
      </>
    ),
    under: (
      <>
        <Head title={`${ai.name} połączysz po 18. urodzinach`}>{`${ai.name} jest od 18 lat. Taką zasadę ma ${ai.company}.`}</Head>
        <Rules rows={[["AI nie jest konieczne", "Wszystko w Humaday zrobisz też ręcznie."]]} />
      </>
    ),
    wait: (
      <>
        <Head title={`Łączę z ${ai.program}`}>{`Jeśli otworzy się przeglądarka, zaloguj się tam swoim kontem ${ai.name}. Program sam przejdzie dalej.`}</Head>
        <ol className="m-0 list-none rounded-[10px] border border-black/[.07] p-0">
          {(isFound ? [`${ai.program} znaleziony`, "Sprawdzam logowanie", "Wybór danych"] : [`Szukam ${ai.program}`, "Logowanie", "Wybór danych"]).map((text, i) => {
            const isDone = isFound && i === 0;
            const isNow = i === (isFound ? 1 : 0);
            return (
              <li key={i} aria-current={isNow ? "step" : undefined} className={cn("flex min-h-12 items-center gap-3 border-black/[.07] px-4 text-[#62626a] not-first:border-t", isDone && "text-[#2f5239]", isNow && "font-medium text-foreground")}>
                <i
                  aria-hidden="true"
                  className={cn("grid size-[18px] flex-none place-items-center rounded-full border-[1.5px] border-[#c9c9c5]", isDone && "border-brand bg-brand text-white", isNow && "animate-spin border-[rgba(63,115,80,.25)] border-t-brand motion-reduce:animate-none")}
                >
                  {isDone && <Check size={11} strokeWidth={3.5} />}
                </i>
                {text}
              </li>
            );
          })}
        </ol>
        <div>
          <Button type="button" variant="outline" onClick={start}>
            {AGAIN}
          </Button>
        </div>
        <p className={HELP}>{`Hasło wpisujesz tylko na stronie ${ai.name}. Humaday go nie widzi.`}</p>
      </>
    ),
    missing: (
      <>
        <Head title={`Nie widzę ${ai.program} na tym komputerze`}>{`To osobny program firmy ${ai.company}. Humaday łączy się przez niego z ${ai.name}.`}</Head>
        <Rules
          rows={[
            ["1. Zainstaluj", `Pobierz ${ai.program} ze strony ${ai.company}.`],
            ["2. Wróć tutaj", `Kliknij „${AGAIN}”. Potem zalogujesz się w przeglądarce.`],
          ]}
        />
        <div>
          <Button asChild variant="outline" className="has-[>svg]:px-4">
            <a href={ai.programUrl} target="_blank" rel="noopener noreferrer">
              {`Otwórz stronę ${ai.program}`}
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        </div>
      </>
    ),
    offline: <Head title={problem.offline.title}>{problem.offline.text}</Head>,
    failed: <Head title={problem.failed.title}>{problem.failed.text}</Head>,
    "signed-out": <Head title={problem["signed-out"].title}>{problem["signed-out"].text}</Head>,
    access: (
      <>
        <Head title="Co AI może zobaczyć?">Wybierasz raz, dla każdego AI, które połączysz w programie.</Head>
        <AccessForm modules={data.modules} asksAbout={data.asksAbout} access={access} onChange={setAccess} onConnect={connect} error={error} />
      </>
    ),
    done: (
      <>
        <Head title={`${ai.name} jest połączony`}>Zacznie od jednego krótkiego pytania. Później znajdziesz go w pasku po lewej, pod „Asystent”.</Head>
        <Rules
          rows={[
            ["Odczyt", `${access.about ? "O Tobie, " : ""}${names(access.read)}`],
            ["Modyfikacja", names(access.change)],
            ["Zmienisz zdanie?", "AI rozłączysz w Ustawieniach, w zakładce Połączenia."],
          ]}
        />
      </>
    ),
  };

  const startSteps = [...stepParts(data.asksAbout).map((part) => part.name), AI_STEP_NAME];
  const main = {
    pick: (
      <Button type="button" onClick={() => (data.isAdult ? start() : setStep("age"))}>
        Dalej
      </Button>
    ),
    age: (
      <Button type="button" className={MAIN} disabled={isAdult === null} onClick={() => (isAdult ? start() : setStep("under"))}>
        Dalej
      </Button>
    ),
    under: (
      <Button asChild>
        <Link href={home.href}>{home.back}</Link>
      </Button>
    ),
    wait: (
      <Button type="button" className={MAIN} disabled>
        Dalej
      </Button>
    ),
    access: (
      <Button type="submit" className={MAIN} form={ACCESS_FORM} disabled={saving || access.read.length === 0}>
        Połącz
      </Button>
    ),
    done: (
      <Button asChild>
        <Link href={isStart ? PROGRAM_HOME : home.href}>{home.done}</Link>
      </Button>
    ),
  }[step as string] ?? (
    <Button type="button" onClick={start}>
      {AGAIN}
    </Button>
  );

  return (
    <div className="grid h-dvh min-h-[600px] w-full flex-none grid-cols-[660px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden bg-white text-sm leading-5 text-[#18181b] max-[1100px]:grid-cols-1">
      <main className="flex min-h-0 flex-col gap-5 border-r border-black/[.07] px-11 py-6">
        <div className="flex h-8 flex-none items-center justify-between">
          <Logo size={26} withWordmark />
          {isStart && (
            <SignOutForm>
              <Button type="submit" variant="ghost" size="sm" className="h-8 px-3 text-[13px]">
                Wyloguj
              </Button>
            </SignOutForm>
          )}
        </div>
        {isStart && <StepBar names={startSteps} current={startSteps.length} />}
        <div ref={bodyRef} tabIndex={-1} role="region" aria-label="Połącz AI" aria-live="polite" className={cn("-mx-2 flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto px-2 py-1 outline-none [scrollbar-width:thin]", step === "access" && "scroll-pb-[300px] pb-0")}>
          <div key={step} className={cn("flex animate-[rh-rise_.45s_cubic-bezier(.16,1,.3,1)_both] flex-col motion-reduce:animate-none", step === "access" ? "gap-6" : "gap-[18px]")}>
            {screens[step]}
          </div>
        </div>
        <div className={cn("flex flex-none items-center gap-2", step !== "access" && "border-t border-black/[.07] pt-4")}>
          {step === "pick" ? null : step !== "done" && isStart ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                tries.current++;
                setStep("pick");
              }}
            >
              <ArrowLeft aria-hidden="true" />
              Wstecz
            </Button>
          ) : step !== "done" ? (
            <Button asChild variant="ghost">
              <Link href={home.href}>
                <ArrowLeft aria-hidden="true" />
                {home.back}
              </Link>
            </Button>
          ) : found === "ready" ? null : (
            <Button type="button" variant="ghost" onClick={() => setStep("access")}>
              <ArrowLeft aria-hidden="true" />
              Wstecz
            </Button>
          )}
          <span className="flex-1" />
          {isStart && step !== "under" && (
            <Button asChild variant={step === "done" ? "outline" : "ghost"}>
              <Link href={START}>{step === "done" ? home.back : "Pomiń na razie"}</Link>
            </Button>
          )}
          {main}
        </div>
      </main>
      <aside aria-hidden="true" className="relative min-w-0 overflow-hidden max-[1100px]:hidden">
        <AssistantScene target={{ ...ASSISTANT[step], nod: [step, access.read.length, access.change.length, access.agreed, access.about].join() }} />
      </aside>
    </div>
  );
}

const Head = ({ title, children }: { title: string; children: string }) => (
  <div className="flex flex-col gap-2">
    <h1 className="m-0 font-[family-name:var(--font-heading)] text-[34px] leading-[38px] font-medium tracking-[-.03em] text-balance">{title}</h1>
    <p className="m-0 text-pretty text-[#52525b]">{children}</p>
  </div>
);

const Rules = ({ rows }: { rows: [name: string, text: string][] }) => (
  <ul className="m-0 list-none border-t border-black/[.07] p-0">
    {rows.map(([name, text]) => (
      <li key={name} className="grid grid-cols-[170px_minmax(0,1fr)] gap-4 border-b border-black/[.07] py-3">
        <b className="font-medium">{name}</b>
        <span className="text-pretty text-[#52525b]">{text}</span>
      </li>
    ))}
  </ul>
);
