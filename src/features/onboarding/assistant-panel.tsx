// Beside the questions about the person sits the assistant and says what it will do with the answer; beside the tones
// it talks.
import { AssistantScene, AssistantTable, SCENE_COLORS, type AssistantTarget } from "@/components/brand/assistant/assistant-scene";
import { TONE_QUESTION, TONES, type Tone } from "@/features/assistant/memory/tones";
import { aboutLines, BEST_TIMES, countValues, HARD, ownText, STEP, type OnboardingDraft, type Step } from "./model";

const ASIDE = "relative flex min-w-0 flex-col justify-end overflow-hidden max-[1100px]:hidden";

const HEARD: Record<(typeof HARD)[number], string> = {
  "Brakuje mi czasu": "Poszukamy krótkich okien, które już masz.",
  "Biorę na siebie za dużo": "Gdy dzień będzie za pełny, zapytam, co może wypaść.",
  "Odkładam na później": "Podzielimy to na kawałek, który zrobisz w kwadrans.",
  "Nie wiem, od czego zacząć": "Zawsze podam Ci jeden pierwszy krok.",
  "Szybko tracę zapał": "Zaczniemy od małych rzeczy, do których łatwo wrócić.",
  "Rozprasza mnie telefon": "Ułożymy krótkie bloki z przerwą na telefon.",
  "Trudno mi odmawiać": "Zanim coś dołożysz, pokażę Ci, ile masz już w planie.",
  "Nie wiem, czego chcę": "Nie musisz wiedzieć. Będziemy próbować małych rzeczy.",
};

// For a person who does not train
const PROJECT_QUESTION = "Nie chce mi się dziś siedzieć nad projektem";
const PROJECT_EXAMPLES: Record<Tone, string> = {
  friend: "Jasne, odpuść dziś. W czwartek o 16:00 masz wolne. Przenieść projekt?",
  coach: "A kwadrans zamiast półtorej godziny? Też się liczy. Jeśli nie dziś, to czwartek o 16:00. Co wybierasz?",
  plain: "Czwartek, 16:00, jest wolny. Przenieść projekt?",
};

type Said = { title: string; text: string; assistant: AssistantTarget };
function saidAt(step: Step, { about, name }: OnboardingDraft): Said {
  if (step === STEP.hard) {
    // The answer ticked last
    const last = about.hard.at(-1) as (typeof HARD)[number] | undefined;
    const hasAnswer = last !== undefined || ownText(about, "hardOwn").trim() !== "";
    return {
      title: hasAnswer ? "To się da ogarnąć." : "Co Ci przeszkadza?",
      text: last ? HEARD[last] : hasAnswer ? "Wezmę to pod uwagę, gdy będziemy planować." : "Odpowiedz tylko na to, na co masz ochotę. Każde pytanie możesz pominąć.",
      assistant: { color: SCENE_COLORS.red, nod: [step, about.hard.length].join() },
    };
  }
  if (step === STEP.dream) {
    const hasDream = ownText(about, "dream").trim() !== "";
    return {
      title: hasDream ? "Zapamiętam." : "Nie spiesz się.",
      text: hasDream ? "Gdy zapytasz, co dalej, poszukamy na to miejsca w zwykłym tygodniu." : "Jeśli nic nie przychodzi Ci do głowy, pomiń to pytanie. Wrócisz do niego później.",
      assistant: { color: SCENE_COLORS.yellow, pose: hasDream ? "watch" : "think", nod: [step, hasDream].join() },
    };
  }
  if (step === STEP.values) {
    const count = countValues(about);
    return {
      title: count ? "Od tego zaczniemy." : "Co jest najważniejsze?",
      text: count ? "Gdy dwie rzeczy wypadną o tej samej porze, pierwszeństwo dostanie to, co dla Ciebie ważne." : "Nie ma złych odpowiedzi. Zmienisz je, kiedy zechcesz.",
      assistant: { color: SCENE_COLORS.blue, nod: [step, count].join() },
    };
  }
  if (step === STEP.time) {
    const when = about.time && BEST_TIMES[about.time].when;
    const keeps = about.keep.length > 0 || ownText(about, "keepOwn").trim() !== "";
    const texts = [
      about.time && (when ? `Ważne rzeczy zaproponuję ${when}.` : "Będę pytać, zanim zaproponuję godzinę."),
      keeps && "Tego, co ma zostać na swoim miejscu, nie ruszę bez pytania.",
    ].filter(Boolean);
    return {
      title: texts.length ? "Dobrze wiedzieć." : "Każdy ma swoją porę.",
      text: texts.length ? texts.join(" ") : "Za chwilę ułożysz z tego swój pierwszy dzień.",
      assistant: { color: SCENE_COLORS.green, nod: [step, about.time, about.keep.length].join() },
    };
  }
  const isKnown = aboutLines(about).some((line) => !line.isRemoved);
  return {
    title: `${isKnown ? "Miło Cię poznać" : "Reszta przyjdzie z czasem"}${name.trim() ? `, ${name.trim()}` : ""}.`,
    text: "Wszystko, co tu widzisz, pochodzi od Ciebie. Nic nie dopiszę bez pytania.",
    assistant: { color: SCENE_COLORS.yellow, nod: step },
  };
}

export function AssistantPanel({ step, draft }: { step: Step; draft: OnboardingDraft }) {
  const { title, text, assistant } = saidAt(step, draft);
  return (
    <aside aria-label="Asystent" className={ASIDE}>
      <AssistantScene target={assistant} />
      <AssistantTable className="min-h-[212px] px-14 pt-[30px] pb-10">
        <div aria-live="polite">
          <h2 className="m-0 font-[family-name:var(--font-heading)] text-[38px] leading-[42px] font-medium tracking-[-.03em] text-balance text-[#101411]">{title}</h2>
          <p className="m-0 mt-3 max-w-[520px] text-base leading-6 text-pretty text-[#4b544d]">{text}</p>
        </div>
      </AssistantTable>
    </aside>
  );
}

export function TonePanel({ draft }: { draft: OnboardingDraft }) {
  const { tone } = draft;
  const trains = draft.goals.includes("train");
  return (
    <aside aria-label="Przykład rozmowy" className={`${ASIDE} gap-3 px-8 py-10`}>
      <AssistantScene target={{ color: SCENE_COLORS.blue, nod: tone }} />
      <span className="kk-12 relative z-[2] self-start rounded-[4px] border border-black/[.07] bg-white px-2 py-1">
        :: przykład · <b>{TONES[tone].label}</b>
      </span>
      <div data-window="" className="relative z-[1] flex min-h-[232px] w-full max-w-[960px] flex-col gap-[18px] rounded-[12px] border border-black/10 bg-white px-7 pt-[26px] pb-[30px] shadow-[0_1px_2px_rgba(0,0,0,.05),0_24px_48px_-24px_rgba(16,24,40,.25)]">
        <span className="max-w-[78%] self-end rounded-[12px_12px_4px_12px] bg-[#f0f0ee] px-3.5 py-2.5 text-[15px] leading-[22px]">{trains ? TONE_QUESTION : PROJECT_QUESTION}</span>
        <p aria-live="polite" className="m-0 max-w-[88%] text-[17px] leading-[26px] text-pretty">
          {trains ? TONES[tone].example : PROJECT_EXAMPLES[tone]}
        </p>
        <span className="text-[12.5px] leading-[17px] text-[#6b6b73]">{tone === "coach" ? "Gdy coś Cię boli albo chorujesz, Coach nie namawia." : "Termin zmieni się dopiero po Twojej zgodzie."}</span>
      </div>
    </aside>
  );
}
