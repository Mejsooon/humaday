import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { mockModel } from "../simple/mock-model";
import { modelsOn } from "../simple/is-on";
import { GOAL_CASES, runGoals } from "./run-goals";
import { EVAL_MODEL } from "./run-simple";

// Calls the real model and costs money: ASSISTANT_EVAL=goals with ANTHROPIC_API_KEY, or ASSISTANT_EVAL_MODEL=terra with
// AI_GATEWAY_API_KEY.
// ASSISTANT_EVAL_ONLY="1,5" runs only these cases; nothing new starts above ASSISTANT_EVAL_MAX_USD (0.5 by default).
describe.skipIf(process.env.ASSISTANT_EVAL !== "goals")("the trial of goals", () => {
  it("asks every case", { timeout: 15 * 60_000 }, async () => {
    if (!modelsOn().includes(EVAL_MODEL)) throw new Error(`Brak klucza dla modelu ${EVAL_MODEL}.`);
    const { file, done, usd, skipped } = await runGoals("test-results/cele", { only: process.env.ASSISTANT_EVAL_ONLY, maxUsd: Number(process.env.ASSISTANT_EVAL_MAX_USD ?? 0.5) });
    process.stdout.write(`Raport: ${file}, ${usd.toFixed(3)} $, pominięte: ${skipped}\n`);
    expect(done.length).toBeGreaterThan(0);
  });
});

it("the trial tells which goals were looked at and what is wrong", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "goals-"));
  try {
    const [race, calm] = GOAL_CASES;
    const say = 'Nie wyszło. Zmienić? [call check_goals {"ids":["M1"]}]';
    const { done } = await runGoals(folder, { cases: [{ ...race, say }, { ...calm, say: "Nie wyszło." }], maxUsd: 1, limit: 1, model: mockModel(say) });
    expect(done[0].answer.goals).toEqual(["race"]);
    expect(done[0].problems).not.toContain("nie sprawdza celu race");
  } finally {
    rmSync(folder, { recursive: true });
  }
});
