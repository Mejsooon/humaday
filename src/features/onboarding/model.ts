// The model of onboarding: goals, questions about the person, the day axis, one habit, the tone of the AI and a summary.
// Times are minutes from midnight.
import { BEST_TIME_LABEL, KEEP_LABEL } from "@/features/assistant/memory/goals";
import type { Tone } from "@/features/assistant/memory/tones";
import type { AccountModule } from "@/features/modules/model";

// Numbers in the addresses (/onboarding/6). Without the questions about the person 2–5 and 9 do not exist.
export const STEP = { goals: 1, hard: 2, dream: 3, values: 4, time: 5, day: 6, habit: 7, tone: 8, summary: 9 } as const;
export type Step = (typeof STEP)[keyof typeof STEP];
export const isAboutStep = (step: Step) => step >= STEP.hard && step <= STEP.time;
export const stepsFor = (asksAbout: boolean): Step[] => Object.values(STEP).filter((step) => asksAbout || !(isAboutStep(step) || step === STEP.summary));

// Only in the desktop app, after the wizard has ended
export const AI_STEP_NAME = "Twoje AI";

// The parts of the progress bar
export const stepParts = (asksAbout: boolean, late = false): { name: string; from: Step; to: Step }[] => [
  { name: "Cele", from: STEP.goals, to: STEP.goals },
  ...(asksAbout ? [{ name: "O Tobie", from: STEP.hard, to: STEP.time }] : []),
  { name: late ? "Twoje jutro" : "Twój dzień", from: STEP.day, to: STEP.day },
  { name: "Nawyk", from: STEP.habit, to: STEP.habit },
  { name: "Asystent", from: STEP.tone, to: STEP.summary },
];

// Parts saved on the account: 1 goals, 2 the day, 3 everything else, which also ends onboarding. onboarding_step is the
// first one not saved yet.
export type SavedPart = 1 | 2 | 3;

// Without goals (a new account or halfway through the old wizard) always from the start, because goals turn on the
// modules. Answers about the person are not kept before the end, so they never count as done.
export function resumeStep(saved: number, goals: string[] | null, asksAbout: boolean): Step {
  if (saved <= 1 || !(goals ?? []).some((g) => (GOAL_KEYS as string[]).includes(g))) return STEP.goals;
  return saved >= 3 ? STEP.habit : asksAbout ? STEP.hard : STEP.day;
}

// After a refresh the wizard starts at `reached`, but moving inside it needs no more saves until the end of a part
export const openTo = (reached: Step): Step => (reached === STEP.goals ? STEP.goals : reached === STEP.habit ? STEP.summary : STEP.day);

// ---- goals ----

// `module`: the goal turns on a module on the account; null = every account has it
export const GOALS = [
  { key: "train", title: "Regularnie trenować", area: "Sport", module: null },
  { key: "sleep", title: "Lepiej spać", area: "Nawyki i sen", module: null },
  { key: "learn", title: "Uczyć się i więcej czytać", area: "Nauka", module: "nauka" },
  { key: "proj", title: "Kończyć swoje projekty", area: "Projekty", module: "projekty" },
  { key: "money", title: "Wiedzieć, na co idą pieniądze", area: "Wydatki", module: "pieniadze" },
  { key: "food", title: "Jeść lepiej", area: "Odżywianie", module: "odzywianie" },
  { key: "travel", title: "Planować wyjazdy", area: "Podróże", module: "podroze" },
  { key: "pass", title: "Uporządkować hasła", area: "Hasła", module: null },
] as const satisfies readonly { key: string; title: string; area: string; module: AccountModule | null }[];

export type GoalKey = (typeof GOALS)[number]["key"];
export const GOAL_KEYS: GoalKey[] = GOALS.map((g) => g.key);
// Hidden without the consent to health data
export const HEALTH_GOALS: readonly GoalKey[] = ["train", "sleep", "food"];

export const SPORTS = ["Bieganie", "Siłownia", "Rower", "Pływanie", "Joga", "Pole dance", "Wspinaczka"] as const;
export type Sport = (typeof SPORTS)[number];

export const modulesForGoals = (goals: readonly GoalKey[]): AccountModule[] =>
  GOALS.flatMap((g) => (g.module && goals.includes(g.key) ? [g.module] : []));

// ---- the day axis 7–23, every quarter ----

export const DAY_FROM = 7 * 60;
export const DAY_TO = 23 * 60;
export const QUARTER = 15;
// From this hour on tomorrow is planned
export const EVENING = 20 * 60;
export const NEEDED_BLOCKS = 2;
export const MAX_BLOCKS = 12;

// From the app's category palette, so that the pastels on /dzis and the color picker work
export const CATEGORY_COLORS = {
  Praca: "#1d4ed8",
  Sport: "#c2410c",
  Nauka: "#0e7490",
  Projekty: "#7c3aed",
  Dom: "#a16207",
  Zdrowie: "#15803d",
} as const;
export type CategoryName = keyof typeof CATEGORY_COLORS;
export const CATEGORY_NAMES = Object.keys(CATEGORY_COLORS) as CategoryName[];

// Categories of a new account: three everyday ones and those from the goals
export function categoriesForGoals(goals: readonly GoalKey[]): CategoryName[] {
  return CATEGORY_NAMES.filter(
    (n) => (n !== "Sport" || goals.includes("train")) && (n !== "Nauka" || goals.includes("learn")) && (n !== "Projekty" || goals.includes("proj")),
  );
}

export type DraftBlock = { id: string; title: string; category: CategoryName; start: number; end: number };
export type Suggestion = { title: string; category: CategoryName; duration: number; at: number };

// Suggestions come only from goals; those already on the axis are left out
export const OWN_PROJECT = "Mój projekt";
export function suggestions(goals: readonly GoalKey[], sports: readonly Sport[], blocks: readonly DraftBlock[], bestTime: BestTime | null = null): Suggestion[] {
  const has = (k: GoalKey) => goals.includes(k);
  const list: Suggestion[] = [{ title: "Praca albo zajęcia", category: "Praca", duration: 240, at: 9 * 60 }];
  if (has("train"))
    (sports.length > 0 ? sports.slice(0, 2) : ["Trening"]).forEach((s, i) => list.push({ title: s, category: "Sport", duration: 60, at: (18 - i) * 60 }));
  if (has("learn")) list.push({ title: "Czytanie", category: "Nauka", duration: 30, at: 20 * 60 + 30 });
  if (has("proj")) list.push({ title: OWN_PROJECT, category: "Projekty", duration: 90, at: bestTime ? BEST_TIMES[bestTime].at : 16 * 60 });
  if (has("food")) list.push({ title: "Obiad", category: "Zdrowie", duration: 45, at: 13 * 60 + 15 });
  if (has("money")) list.push({ title: "Przejrzeć wydatki", category: "Dom", duration: 15, at: 19 * 60 + 30 });
  if (has("travel")) list.push({ title: "Plan wyjazdu", category: "Dom", duration: 30, at: 19 * 60 });
  if (has("sleep")) list.push({ title: "Wyciszenie przed snem", category: "Zdrowie", duration: 30, at: 22 * 60 });
  list.push({ title: "Spacer", category: "Zdrowie", duration: 30, at: 17 * 60 });
  return list.slice(0, 7).filter((s) => !blocks.some((b) => b.title === s.title));
}

// The earliest quarter a block can go to (the past part of the day is taken)
export const firstFree = (nowMin: number | null) =>
  nowMin === null ? DAY_FROM : Math.max(DAY_FROM, Math.ceil(nowMin / QUARTER) * QUARTER);

export const overlaps = (blocks: readonly DraftBlock[], start: number, end: number, id?: string) =>
  blocks.some((b) => b.id !== id && start < b.end && end > b.start);

// The nearest free place of this length, by quarters in both directions; null = none
export function nearestFree(blocks: readonly DraftBlock[], at: number, duration: number, min: number, id?: string): number | null {
  const start = Math.round(at / QUARTER) * QUARTER;
  for (let i = 0; i <= (DAY_TO - DAY_FROM) / QUARTER + 8; i++) {
    for (const direction of [1, -1]) {
      const s = start + direction * i * QUARTER;
      if (s >= min && s + duration <= DAY_TO && !overlaps(blocks, s, s + duration, id)) return s;
    }
  }
  return null;
}

// The end dragged to `at`: by quarters, at least 15 minutes, at most until the next block
export function resizedEnd(blocks: readonly DraftBlock[], block: DraftBlock, at: number): number {
  const limit = Math.min(DAY_TO, ...blocks.filter((b) => b.id !== block.id && b.start >= block.end).map((b) => b.start));
  return Math.max(block.start + QUARTER, Math.min(limit, Math.round(at / QUARTER) * QUARTER));
}

// "18:00 Kolacja" → a block from that time, at most an hour and until the next block
export function parseOwnBlock(
  text: string,
  blocks: readonly DraftBlock[],
  min: number,
): { ok: true; title: string; start: number; end: number } | { ok: false; message: string } {
  const t = text.trim();
  if (!t) return { ok: false, message: "Wpisz godzinę i nazwę, np. 18:00 Kolacja." };
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s+(.+)$/.exec(t);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return { ok: false, message: "Zacznij od godziny, np. 18:00 Kolacja." };
  const start = Math.round((Number(m[1]) * 60 + Number(m[2] ?? 0)) / QUARTER) * QUARTER;
  if (start < DAY_FROM) return { ok: false, message: "Oś zaczyna się o 7:00." };
  if (start < min) return { ok: false, message: "Ta godzina już minęła." };
  if (start >= DAY_TO) return { ok: false, message: "Oś kończy się o 23:00." };
  if (overlaps(blocks, start, start + QUARTER)) return { ok: false, message: `O ${hhmm(start)} masz już coś na osi.` };
  const end = Math.min(DAY_TO, start + 60, ...blocks.filter((b) => b.start > start).map((b) => b.start));
  return { ok: true, title: (m[3].charAt(0).toUpperCase() + m[3].slice(1)).slice(0, 120), start, end };
}

// ---- the habit ----

export function habitIdeas(goals: readonly GoalKey[]): string[] {
  const has = (k: GoalKey) => goals.includes(k);
  return [
    has("learn") && "Czytanie 20 min",
    has("train") && "Rozciąganie 10 min",
    has("food") && "Warzywa do obiadu",
    has("sleep") && "Bez telefonu po 22:30",
    has("proj") && "Jeden mały krok w projekcie",
    "Woda 2 l",
    "Plan na jutro, 5 min",
    "Spacer 20 min",
  ]
    .filter((x) => x !== false)
    .slice(0, 6);
}

export type When = { key: string; chip: string; phrase: string; time: number };

// "po: Siłownia" is the time the block ends: the blocks of the day are for one day only, so the habit gets just the time
export function whenOptions(blocks: readonly DraftBlock[]): When[] {
  return [
    ...[...blocks]
      .sort((a, b) => a.start - b.start)
      .slice(0, 4)
      .map((b) => ({ key: b.id, chip: `po: ${b.title}`, phrase: `zaraz po bloku „${b.title}”`, time: b.end })),
    { key: "rano", chip: "rano", phrase: "rano", time: 8 * 60 },
    { key: "wieczorem", chip: "wieczorem", phrase: "wieczorem", time: 20 * 60 },
  ];
}

export const FREQUENCIES = [
  { key: "daily", chip: "codziennie", start: "Codziennie" },
  { key: "workdays", chip: "w dni robocze", start: "W dni robocze" },
  { key: "three", chip: "3 razy w tygodniu", start: "3 razy w tygodniu" },
] as const;
export type Frequency = (typeof FREQUENCIES)[number]["key"];

// ---- about the person ----

export const HARD = ["Brakuje mi czasu", "Biorę na siebie za dużo", "Odkładam na później", "Nie wiem, od czego zacząć", "Szybko tracę zapał", "Rozprasza mnie telefon", "Trudno mi odmawiać", "Nie wiem, czego chcę"] as const;
export const DREAMS = ["Otworzyć własną firmę", "Nauczyć się nowego języka", "Pojechać gdzieś na miesiąc", "Mieć wolne weekendy"] as const;
export const VALUES = ["Rodzina i bliscy", "Czas dla siebie", "Spokój", "Praca i rozwój", "Bezpieczeństwo finansowe", "Niezależność", "Tworzenie własnych rzeczy", "Nowe miejsca i przygody"] as const;
export const MAX_VALUES = 3;
// at: where the project of the person is suggested; when: the same in a sentence, null = no one good time
export const BEST_TIMES = {
  am: { label: "Rano", at: 8.5 * 60, when: "rano" },
  mid: { label: "W środku dnia", at: 13 * 60, when: "w środku dnia" },
  pm: { label: "Wieczorem", at: 19.5 * 60, when: "wieczorem" },
  any: { label: "Różnie", at: 16 * 60, when: null },
} as const;
export type BestTime = keyof typeof BEST_TIMES;
export const KEEPS = ["Poranki", "Przerwa na obiad", "Wieczory", "Soboty", "Niedziele"] as const;

export type About = {
  hard: string[];
  values: string[];
  keep: string[];
  time: BestTime | null;
  own: Record<OwnField, string>;
  // Corrected and removed in the summary, by the id of the line
  edits: Record<string, string>;
  removed: string[];
};
export type OwnField = "hardOwn" | "dream" | "why" | "valueOwn" | "keepOwn";
export const NO_ANSWERS: About = { hard: [], values: [], keep: [], time: null, own: { hardOwn: "", dream: "", why: "", valueOwn: "", keepOwn: "" }, edits: {}, removed: [] };

// An answer changed in its own question is shown in the summary as it is now
function withoutCorrection({ edits, removed }: About, id: string): Pick<About, "edits" | "removed"> {
  return { edits: Object.fromEntries(Object.entries(edits).filter(([key]) => key !== id)), removed: removed.filter((key) => key !== id) };
}
export const ownText = (about: About, field: OwnField) => about.edits[field] ?? about.own[field];
export const setOwnText = (about: About, field: OwnField, text: string): About => ({ ...about, ...withoutCorrection(about, field), own: { ...about.own, [field]: text } });
export const toggleAnswer = (about: About, list: "hard" | "values" | "keep", answer: string): About => ({
  ...about,
  ...withoutCorrection(about, `${list}:${answer}`),
  [list]: about[list].includes(answer) ? about[list].filter((a) => a !== answer) : [...about[list], answer],
});
export const pickTime = (about: About, time: BestTime): About => ({ ...about, ...withoutCorrection(about, "time"), time });
export const countValues = (about: About) => about.values.length + (ownText(about, "valueOwn").trim() ? 1 : 0);

// "Pomiń na razie" leaves nothing from the skipped question
export function skipQuestion(about: About, step: Step): About {
  const clear = (fields: OwnField[], rest: Partial<About> = {}) => ({ ...fields.reduce((next, field) => setOwnText(next, field, ""), about), ...rest });
  if (step === STEP.hard) return clear(["hardOwn"], { hard: [] });
  if (step === STEP.dream) return clear(["dream", "why"]);
  if (step === STEP.values) return clear(["valueOwn"], { values: [] });
  return clear(["keepOwn"], { keep: [], time: null });
}

// One line of the summary is one thing in the memory; only "Po co" belongs to the dream
export type Line = { id: string; kind: "hard" | "dream" | "why" | "value" | "time" | "keep"; label: string; text: string; isRemoved: boolean };
export function aboutLines(about: About): Line[] {
  const line = (kind: Line["kind"], label: string, id: string, text: string): Line => ({ id, kind, label, text: about.edits[id] ?? text, isRemoved: about.removed.includes(id) });
  // One line, as it will be saved
  const own = (kind: Line["kind"], label: string, field: OwnField) => (about.own[field].trim() ? [line(kind, label, field, about.own[field].replace(/\s+/g, " ").trim())] : []);
  const dream = own("dream", "Marzenie", "dream");
  return [
    ...about.hard.map((text) => line("hard", "Trudne dla Ciebie", `hard:${text}`, text)),
    ...own("hard", "Trudne dla Ciebie", "hardOwn"),
    ...dream,
    ...(dream.some((d) => !d.isRemoved && d.text.trim() !== "") ? own("why", "Po co", "why") : []),
    ...about.values.map((text) => line("value", "Ważne dla Ciebie", `values:${text}`, text)),
    ...own("value", "Ważne dla Ciebie", "valueOwn"),
    ...(about.time ? [line("time", BEST_TIME_LABEL, "time", BEST_TIMES[about.time].label)] : []),
    ...about.keep.map((text) => line("keep", KEEP_LABEL, `keep:${text}`, text)),
    ...own("keep", KEEP_LABEL, "keepOwn"),
  ];
}

// What goes to the server after "Zapisz"
export type Answers = Record<"hard" | "values" | "keep", string[]> & Record<"dream" | "why", string | null> & { time: BestTime | null };
export function answersOf(about: About): Answers {
  const kept = aboutLines(about).filter((line) => !line.isRemoved && line.text.trim() !== "");
  const texts = (kind: Line["kind"]) => kept.filter((line) => line.kind === kind).map((line) => line.text.trim());
  const dream = texts("dream")[0] ?? null;
  return { hard: texts("hard"), values: texts("value"), keep: texts("keep"), dream, why: dream && (texts("why")[0] ?? null), time: kept.some((line) => line.kind === "time") ? about.time : null };
}

// ---- the whole ----

export type OnboardingDraft = {
  name: string;
  goals: GoalKey[];
  sports: Sport[];
  blocks: DraftBlock[];
  habit: string;
  // A key from whenOptions; null = not chosen yet
  when: string | null;
  frequency: Frequency;
  tone: Tone;
  about: About;
};

export function canContinue(step: Step, d: OnboardingDraft): boolean {
  if (step === STEP.goals) return d.name.trim() !== "" && d.goals.length > 0;
  // The reason is kept only together with the dream
  if (step === STEP.dream) return !ownText(d.about, "why").trim() || ownText(d.about, "dream").trim() !== "";
  if (step === STEP.day) return d.blocks.length >= NEEDED_BLOCKS;
  if (step !== STEP.habit) return true;
  return d.habit.trim() !== "" && whenOptions(d.blocks).some((w) => w.key === d.when);
}

// 1110 → "18:30"
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
// 90 → "1,5 h", 30 → "30 min"
export const lengthLabel = (min: number) => (min >= 60 ? `${String(min / 60).replace(".", ",")} h` : `${min} min`);
