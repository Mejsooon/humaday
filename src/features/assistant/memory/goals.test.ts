import { expect, it } from "vitest";

import { goalNumbers, goalSchema, isForModel, isStale, looksSecret, type GoalInput, type Remembered } from "./goals";

const TODAY = "2026-12-27";
const memory = (kind: Remembered["kind"], createdAt: string, rest: Partial<Remembered> = {}): Remembered => ({ text: "x", kind, createdAt: `${createdAt}T10:00:00Z`, ...rest });

it("asks about old things after 60, 90 and 180 days, and about a goal with a deadline only after it", () => {
  expect(isStale(memory("difficulty", "2026-10-28"), TODAY)).toBe(false);
  expect(isStale(memory("difficulty", "2026-10-27"), TODAY)).toBe(true);
  expect(isStale(memory("difficulty", "2026-01-01", { confirmedAt: "2026-12-01T10:00:00Z" }), TODAY)).toBe(false);
  expect(isStale(memory("goal", "2026-09-28"), TODAY)).toBe(false);
  expect(isStale(memory("goal", "2026-09-27"), TODAY)).toBe(true);
  expect(isStale(memory("goal", "2026-01-01", { targetOn: "2027-03-14" }), TODAY)).toBe(false);
  expect(isStale(memory("goal", "2026-12-20", { targetOn: "2026-12-26" }), TODAY)).toBe(true);
  expect(isStale(memory("preference", "2026-06-29"), TODAY)).toBe(true);
  expect(isStale(memory("plain", "2020-01-01"), TODAY)).toBe(false);
});

it("an old mood and a goal of a module that is switched off never reach the model", () => {
  expect(isForModel(memory("mood", "2026-12-13"), [], TODAY)).toBe(true);
  expect(isForModel(memory("mood", "2026-12-12"), [], TODAY)).toBe(false);
  expect(isForModel(memory("goal", "2026-12-20", { area: "money" }), ["sport"], TODAY)).toBe(false);
  expect(isForModel(memory("goal", "2026-12-20", { area: "money" }), ["money"], TODAY)).toBe(true);
  // A row of the version before has no kind
  expect(isForModel({ text: "x", createdAt: "2020-01-01T00:00:00Z" }, [], TODAY)).toBe(true);
});

it.each(["hasło: kot", "Hasło do wifi to kotek", "PIN 1234", "mój pin to 4821", "4111 1111 1111 1111", "PL61 1090 1014 0000 0712 1981 2874", "sk-ant-api03-abcdefgh1234", "Kot3k!2027"])("takes %s for a secret", (text) => {
  expect(looksSecret(text)).toBe(true);
});
it.each(["Start na 10 km w 50 min", "Zmienić hasło w banku", "Aparat za 4500 zł do 31.05.2027", "Wyjazd 2027-03-12 2027-03-14", "Przebiec półmaraton 2027!", "Nie pije kofeiny po 14:00", "Uporządkować hasła"])("does not take %s for a secret", (text) => {
  expect(looksSecret(text)).toBe(false);
});

it("counts what is missing and how much a month that is", () => {
  expect(goalNumbers({ amount: 4500, balance: 2600, on: "2027-05-31", today: TODAY })).toEqual({ missing: 1900, perMonth: 380 });
  expect(goalNumbers({ amount: 4500, balance: 2600, on: "2026-12-31", today: TODAY })).toEqual({ missing: 1900, perMonth: 1900 });
  expect(goalNumbers({ amount: 100, balance: 250, on: null, today: TODAY })).toEqual({ missing: 0, perMonth: null });
  expect(goalNumbers({ amount: 100, balance: 0, on: TODAY, today: TODAY })).toEqual({ missing: 100, perMonth: null });
});

it("a goal links only to a thing of its own area, and only money has an amount", () => {
  const goal: GoalInput = { text: " Start  na 10 km ", reason: " ", area: "sport", linkKind: "template", linkId: "a0000000-0000-4000-8000-000000000001", targetAmount: null, targetOn: null, isMain: false };
  expect(goalSchema.parse(goal)).toMatchObject({ text: "Start na 10 km", reason: null });
  expect(goalSchema.safeParse({ ...goal, area: "money" }).success).toBe(false);
  expect(goalSchema.safeParse({ ...goal, linkId: null }).success).toBe(false);
  expect(goalSchema.safeParse({ ...goal, targetAmount: 100 }).success).toBe(false);
});
