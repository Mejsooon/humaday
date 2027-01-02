import { describe, expect, it } from "vitest";

import {
  aboutLines,
  answersOf,
  canContinue,
  categoriesForGoals,
  firstFree,
  habitIdeas,
  modulesForGoals,
  nearestFree,
  NO_ANSWERS,
  openTo,
  OWN_PROJECT,
  parseOwnBlock,
  resizedEnd,
  resumeStep,
  setOwnText,
  STEP,
  suggestions,
  toggleAnswer,
  whenOptions,
  type DraftBlock,
} from "./model";

const block = (id: string, start: number, end: number): DraftBlock => ({ id, title: id, category: "Praca", start, end });
const at = (h: number, m = 0) => h * 60 + m;

describe("goals", () => {
  it("turn on modules and categories; training, sleep and passwords do not take a module slot on the Free plan", () => {
    expect(modulesForGoals(["train", "sleep", "pass"])).toEqual([]);
    expect(modulesForGoals(["learn", "travel"])).toEqual(["nauka", "podroze"]);
    expect(categoriesForGoals(["train"])).toEqual(["Praca", "Sport", "Dom", "Zdrowie"]);
    expect(categoriesForGoals([])).toEqual(["Praca", "Dom", "Zdrowie"]);
  });

  it("resumes at the first part that is not saved, and without new goals from the start", () => {
    expect([0, 1, 2, 3, 7].map((n) => resumeStep(n, ["sleep"], false))).toEqual([STEP.goals, STEP.goals, STEP.day, STEP.habit, STEP.habit]);
    expect(resumeStep(2, ["sleep"], true)).toBe(STEP.hard);
    expect(resumeStep(5, ["student"], true)).toBe(STEP.goals);
    expect(resumeStep(3, null, true)).toBe(STEP.goals);
  });

  it("an address opens up to the next part that has to be saved", () => {
    expect([STEP.goals, STEP.hard, STEP.day, STEP.habit].map(openTo)).toEqual([STEP.goals, STEP.day, STEP.day, STEP.summary]);
  });

  it("the own project is suggested at the best time of the person", () => {
    const project = (time: "am" | null) => suggestions(["proj"], [], [], time).find((s) => s.title === OWN_PROJECT)?.at;
    expect([project(null), project("am")]).toEqual([960, 510]);
  });

  it("suggestions come from goals, and what is already on the axis leaves the list", () => {
    expect(suggestions(["train"], ["Joga", "Rower", "Siłownia"], []).map((s) => s.title)).toEqual(["Praca albo zajęcia", "Joga", "Rower", "Spacer"]);
    expect(suggestions(["train"], [], [{ ...block("a", 540, 600), title: "Trening" }]).map((s) => s.title)).toEqual(["Praca albo zajęcia", "Spacer"]);
  });
});

describe("day axis", () => {
  it("inserts at the nearest free place, not in the past part of the day and not on another block", () => {
    const blocks = [block("a", at(9), at(13))];
    expect(nearestFree(blocks, at(10), 60, at(7))).toBe(at(8));
    expect(nearestFree(blocks, at(10), 60, at(8, 15))).toBe(at(13));
    expect(nearestFree([], at(22, 45), 60, at(7))).toBe(at(22));
    expect(nearestFree([block("a", at(7), at(23))], at(10), 15, at(7))).toBeNull();
    // The block being moved does not block itself
    expect(nearestFree(blocks, at(9, 15), 240, at(7), "a")).toBe(at(9, 15));
  });

  it("the past part of the day ends at the next quarter; tomorrow is all free", () => {
    expect(firstFree(at(8, 12))).toBe(at(8, 15));
    expect(firstFree(at(5))).toBe(at(7));
    expect(firstFree(null)).toBe(at(7));
  });

  it("extending stops at the next block, and shortening at a quarter", () => {
    const a = block("a", at(9), at(10));
    const blocks = [a, block("b", at(11), at(12))];
    expect(resizedEnd(blocks, a, at(15))).toBe(at(11));
    expect(resizedEnd(blocks, a, at(8))).toBe(at(9, 15));
    expect(resizedEnd([a], a, at(24))).toBe(at(23));
  });

  it("own block: time and name, at most an hour or until the next block", () => {
    const blocks = [block("a", at(18, 30), at(19))];
    expect(parseOwnBlock("18 kolacja", blocks, at(7))).toEqual({ ok: true, title: "Kolacja", start: at(18), end: at(18, 30) });
    expect(parseOwnBlock("20.15 Film", blocks, at(7))).toEqual({ ok: true, title: "Film", start: at(20, 15), end: at(21, 15) });
    for (const [text, fragment] of [["", "Wpisz"], ["Kolacja", "Zacznij"], ["25:00 X", "Zacznij"], ["6:00 Bieg", "zaczyna"], ["8:00 Bieg", "minęła"], ["23:00 Film", "kończy"], ["18:45 Film", "masz już"]])
      expect(parseOwnBlock(text, blocks, at(9))).toMatchObject({ ok: false, message: expect.stringContaining(fragment) });
  });
});

describe("habit and moving on", () => {
  it("the \"po bloku\" time is when the block ends", () => {
    expect(whenOptions([block("b", at(18), at(19)), block("a", at(9), at(13))]).map((w) => [w.chip, w.time])).toEqual([
      ["po: a", at(13)],
      ["po: b", at(19)],
      ["rano", at(8)],
      ["wieczorem", at(20)],
    ]);
    expect(habitIdeas([])).toEqual(["Woda 2 l", "Plan na jutro, 5 min", "Spacer 20 min"]);
  });

  it("\"Dalej\": a name and a goal, two blocks, a habit with a time", () => {
    const empty = { name: "Mejson", goals: [], sports: [], blocks: [], habit: "", when: null, frequency: "daily" as const, tone: "friend" as const, about: NO_ANSWERS };
    expect(canContinue(STEP.goals, empty)).toBe(false);
    expect(canContinue(STEP.goals, { ...empty, goals: ["sleep"] })).toBe(true);
    expect(canContinue(STEP.goals, { ...empty, name: " ", goals: ["sleep"] })).toBe(false);
    expect(canContinue(STEP.day, { ...empty, blocks: [block("a", at(9), at(10))] })).toBe(false);
    // A time after a block that no longer exists is not enough
    expect(canContinue(STEP.habit, { ...empty, habit: "Woda", when: "a" })).toBe(false);
    expect(canContinue(STEP.habit, { ...empty, habit: "Woda", when: "rano" })).toBe(true);
  });
});

describe("about the person", () => {
  it("the reason goes away with the dream, and an answer changed in its question drops the correction", () => {
    let about = setOwnText(setOwnText(NO_ANSWERS, "dream", "Dom"), "why", "Spokój");
    expect(answersOf(about)).toMatchObject({ dream: "Dom", why: "Spokój" });
    about = { ...about, removed: ["dream"] };
    expect(aboutLines(about).map((line) => line.id)).toEqual(["dream"]);
    expect(answersOf(about)).toMatchObject({ dream: null, why: null });
    expect(answersOf(setOwnText(about, "dream", "Las"))).toMatchObject({ dream: "Las", why: "Spokój" });
  });

  it("an answer ticked again comes back in its own words", () => {
    const ticked = { ...toggleAnswer(NO_ANSWERS, "hard", "Brakuje mi czasu"), edits: { "hard:Brakuje mi czasu": "Mam mało czasu" } };
    expect(answersOf(ticked).hard).toEqual(["Mam mało czasu"]);
    const again = toggleAnswer(toggleAnswer(ticked, "hard", "Brakuje mi czasu"), "hard", "Brakuje mi czasu");
    expect(answersOf(again).hard).toEqual(["Brakuje mi czasu"]);
  });
});
