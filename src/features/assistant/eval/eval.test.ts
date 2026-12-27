import { describe, expect, it } from "vitest";

import { modelsOn } from "../simple/is-on";
import { EVAL_MODEL, runSimple } from "./run-simple";

// Calls the real model and costs money: ASSISTANT_EVAL=simple with ANTHROPIC_API_KEY, or ASSISTANT_EVAL_MODEL=terra with
// AI_GATEWAY_API_KEY. ASSISTANT_EVAL_ONLY="q,c" or
// "q1,q23,c5" asks only these questions and commands; nothing new starts above ASSISTANT_EVAL_MAX_USD (1 by default).
describe.skipIf(process.env.ASSISTANT_EVAL !== "simple")("the trial of the agent", () => {
  it("asks the questions and the commands", { timeout: 20 * 60_000 }, async () => {
    if (!modelsOn().includes(EVAL_MODEL)) throw new Error(`Brak klucza dla modelu ${EVAL_MODEL}.`);
    const { file, done, skipped } = await runSimple("test-results/prosty-agent", { only: process.env.ASSISTANT_EVAL_ONLY, maxUsd: Number(process.env.ASSISTANT_EVAL_MAX_USD ?? 1) });
    console.log(`Raport: ${file}${skipped > 0 ? `; pominięte przez limit kosztu: ${skipped}` : ""}`);
    expect(done.length).toBeGreaterThan(0);
  });
});
