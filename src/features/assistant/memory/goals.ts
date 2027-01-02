// Goals in the memory: their kinds, ages and numbers. No server code: the settings and the phone use it too.
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { idSchema, isoDateSchema } from "@/features/calendar/schemas";
import { oneLine } from "../context/facts";
import type { SourceKey } from "../sources";

export const MEMORY_KINDS = ["plain", "goal", "difficulty", "preference", "mood"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

// Two answers from the start that mean nothing without the question, so the question stands in the text: "Nie ruszać: Niedziele"
export const BEST_TIME_LABEL = "Najlepsza pora";
export const KEEP_LABEL = "Nie ruszać";
export function splitLabel({ kind, text }: { kind?: MemoryKind; text: string }): { label: string | null; prefix: string; text: string } {
  const label = kind === "preference" ? [BEST_TIME_LABEL, KEEP_LABEL].find((l) => text.startsWith(`${l}: `)) : undefined;
  return label ? { label, prefix: `${label}: `, text: text.slice(label.length + 2) } : { label: null, prefix: "", text };
}

export const MAX_GOALS = 10;
export const MAX_GOAL_CHARS = 160;

// source: what the assistant must be allowed to read before it hears about a goal of this area
export const GOAL_AREAS = {
  sport: { label: "Sport", source: "sport", link: "template", linkLabel: "Szablon" },
  money: { label: "Pieniądze", source: "money", link: "account", linkLabel: "Konto" },
  learn: { label: "Nauka", source: "learn", link: "course", linkLabel: "Kurs" },
  projects: { label: "Projekty", source: "projects", link: "project", linkLabel: "Projekt" },
  habits: { label: "Nawyki i sen", source: "habits", link: "habit", linkLabel: "Nawyk" },
  travel: { label: "Podróże", source: "travel", link: "trip", linkLabel: "Wyjazd" },
  food: { label: "Odżywianie", source: "food", link: null, linkLabel: null },
  // Apart from habits, because it needs the consent to health data
  sleep: { label: "Sen", source: "sleep", link: null, linkLabel: null },
} as const satisfies Record<string, { label: string; source: SourceKey; link: string | null; linkLabel: string | null }>;
export type GoalArea = keyof typeof GOAL_AREAS;
export type LinkKind = NonNullable<(typeof GOAL_AREAS)[GoalArea]["link"]>;
export const AREA_KEYS = Object.keys(GOAL_AREAS) as [GoalArea, ...GoalArea[]];
export const LINK_KINDS = ["template", "account", "course", "project", "habit", "trip"] as const satisfies LinkKind[];
export const ORIGINS = ["chat", "settings", "habit", "project", "onboarding"] as const;

export type GoalFields = {
  kind: MemoryKind;
  reason: string | null;
  isMain: boolean;
  area: GoalArea | null;
  linkKind: LinkKind | null;
  linkId: string | null;
  targetAmount: number | null;
  targetOn: IsoDate | null;
  origin: (typeof ORIGINS)[number];
  // When the person last said that it is still true
  confirmedAt: string | null;
};
// Optional, because an older phone sends rows without them
export type Remembered = { text: string; createdAt: string } & Partial<GoalFields>;

// The words of the person, and things that look like a password, a card or a token
const SECRET_WORD = /(?<![\p{L}\d])(?:hasł[oa]|password|passwd|pin|puk|cvv|cvc)(?![\p{L}\d])/iu;
export function looksSecret(text: string): boolean {
  const plain = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
  const after = plain.slice((SECRET_WORD.exec(plain)?.index ?? plain.length));
  return (
    // "hasło: kot", "hasło do wifi to kot", "PIN 1234", but not "zmienić hasło w banku"
    /^\S+(?:\s+\S+){0,4}?\s*(?::|=|\sto\s)\s*\S/iu.test(after) || /^\S+(?:\s+\S+){0,3}?\s+\S*\d\S*/u.test(after)
    // Cards and account numbers
    || /\d(?:[ \p{Pd}]?\d){12,}/u.test(plain)
    // Tokens and strong passwords
    || plain.split(/\s+/).some((word) => !/^https?:/.test(word) && /\p{L}/u.test(word) && /\d/.test(word) && (word.length >= 20 || (word.length >= 8 && /[!@#$%^&*]./.test(word))))
  );
}

const lineSchema = z.string().transform(oneLine).pipe(z.string().min(1).max(MAX_GOAL_CHARS));
export const goalSchema = z
  .object({
    text: lineSchema,
    reason: z.string().transform((text) => oneLine(text) || null).pipe(z.string().max(MAX_GOAL_CHARS).nullable()).nullable(),
    area: z.enum(AREA_KEYS).nullable(),
    linkKind: z.enum(LINK_KINDS).nullable(),
    linkId: idSchema.nullable(),
    targetAmount: z.number().positive().max(100_000_000).nullable(),
    targetOn: isoDateSchema.nullable(),
    isMain: z.boolean(),
  })
  .refine((goal) => (goal.linkKind === null) === (goal.linkId === null) && (goal.linkKind === null || (goal.area !== null && GOAL_AREAS[goal.area].link === goal.linkKind)))
  .refine((goal) => goal.targetAmount === null || goal.area === "money");
export type GoalInput = z.input<typeof goalSchema>;

// Days after which the assistant asks before it relies on it
const ASK_AFTER: Record<MemoryKind, number | null> = { plain: null, goal: 90, difficulty: 60, preference: 180, mood: null };
export const MOOD_DAYS = 14;
const daysBetween = (from: string, to: IsoDate) => Math.round((Date.parse(to) - Date.parse(from.slice(0, 10))) / 86_400_000);
const ageOf = (memory: Remembered, today: IsoDate) => daysBetween(memory.confirmedAt ?? memory.createdAt, today);

export function isStale(memory: Remembered, today: IsoDate): boolean {
  if (memory.kind === "goal" && memory.targetOn) return memory.targetOn < today && (memory.confirmedAt?.slice(0, 10) ?? "") <= memory.targetOn;
  const limit = ASK_AFTER[memory.kind ?? "plain"];
  return limit !== null && ageOf(memory, today) > limit;
}

// What may stand in a question at all. A goal of a module that is switched off does not, not even its name.
export const isForModel = (memory: Remembered, sources: readonly SourceKey[], today: IsoDate): boolean =>
  !(memory.kind === "mood" && ageOf(memory, today) > MOOD_DAYS) && (!memory.area || sources.includes(GOAL_AREAS[memory.area].source));

// What an AI of the person may hear. Notes from conversations can be about health, so without a module with health data it
// gets only what was given where nobody asks about it.
export const HEALTH_SOURCES: readonly SourceKey[] = ["sport", "sleep", "food"];
// Stands among the sources of an answer made of the memory, so that the answer goes away together with the consent
export const ABOUT_PERSON = "about_person";
export type UsedSource = SourceKey | typeof ABOUT_PERSON;
// Answers from the start and things typed in Settings: both places ask not to write about health. A goal from Settings is
// older than that request, so it does not count.
const isFromStart = ({ origin, kind = "plain" }: Remembered) => (origin === "onboarding" && kind !== "mood") || (origin === "settings" && kind === "plain");
// The source with health data that a connected AI needs before it hears this; "any" = one of them; null = none
export function healthSourceOf(memory: Remembered): SourceKey | "any" | null {
  const source = memory.area ? GOAL_AREAS[memory.area].source : null;
  if (source && HEALTH_SOURCES.includes(source)) return source;
  return isFromStart(memory) ? null : "any";
}
// Whose consent let it in
export const sourcesOf = (memory: Remembered, allowed: readonly SourceKey[]): SourceKey[] => [
  ...(memory.area ? [GOAL_AREAS[memory.area].source] : []),
  ...(isFromStart(memory) ? [] : allowed.filter((source) => HEALTH_SOURCES.includes(source))),
];
export const isForConnectedAi = (memory: Remembered, sources: readonly SourceKey[], today: IsoDate): boolean =>
  isForModel(memory, sources, today) && (sources.some((source) => HEALTH_SOURCES.includes(source)) || isFromStart(memory));

// perMonth: over the calendar months that are left, at least one
export function goalNumbers({ amount, balance, on, today }: { amount: number; balance: number; on: IsoDate | null; today: IsoDate }): { missing: number; perMonth: number | null } {
  const missing = Math.max(0, Math.round((amount - balance) * 100) / 100);
  if (!on || on <= today) return { missing, perMonth: null };
  const [year, month] = on.split("-").map(Number);
  const [nowYear, nowMonth] = today.split("-").map(Number);
  return { missing, perMonth: Math.ceil(missing / Math.max(1, (year - nowYear) * 12 + month - nowMonth)) };
}
export const daysLeft = (on: IsoDate, today: IsoDate) => daysBetween(today, on);
