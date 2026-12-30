// Spike: compares Gemini models on the same two questions, read-only, one conversation at a time.
// Usage: node measure-gemini.mjs <folder for raw events, outside the repository> [repeats] [model ...]
// The raw events hold real data of the person: they never go to git.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { startHumadayBridge } from "./chatgpt.mjs";
import { AGY, startGemini } from "./gemini.mjs";

const [folder, repeats = "3", ...chosen] = process.argv.slice(2);
const MODELS = chosen.length > 0 ? chosen : ["gemini-helium-high", "gemini-helium-medium", "gemini-helium-low", "gemini-4-hydrogen-medium"];
const QUESTIONS = ["Co mam jutro w planie?", "A pojutrze?"];
const STOP_BELOW = 0.5;
mkdirSync(folder, { recursive: true });

const left = () => JSON.parse(execFileSync(AGY, ["usage", "--json"], { encoding: "utf8", windowsHide: true })).command.data.groups[0].buckets[0].remaining_fraction;
// The counter may move late, so it is read until it has stood still for a while
async function settled(seconds) {
  const seen = [[0, left()]];
  const start = Date.now();
  let changed = start;
  while (Date.now() - changed < seconds * 1000 && Date.now() - start < 120_000) {
    await sleep(4000);
    const value = left();
    if (value !== seen.at(-1)[1]) {
      changed = Date.now();
      seen.push([Math.round((changed - start) / 1000), value]);
    }
  }
  return seen;
}

const bridge = await startHumadayBridge();
let before = (await settled(12)).at(-1)[1];
console.log("start", before);
// Round by round, so that the time of day and the cache do not favour one model
for (let round = 1, first = true; round <= Number(repeats); round++) for (const model of MODELS) {
  if (before < STOP_BELOW) { console.log("stopped: limit below half"); process.exit(); }
  const events = [];
  const gemini = startGemini({ bridge, model, readOnly: true, onEvent: (event) => events.push(event), extra: ["--log-file", path.join(folder, `${model}-${round}.log`)] });
  const answers = [];
  try {
    for (const question of QUESTIONS) {
      const asked = Date.now();
      const result = await gemini.ask(question);
      answers.push({ seconds: (Date.now() - asked) / 1000, status: result.status, text: result.response, usage: result.usage });
    }
  } catch (error) { answers.push({ failed: error.message }); }
  gemini.stop();
  const counter = await settled(first ? 60 : 20);
  first = false;
  const after = counter.at(-1)[1];
  const steps = events.map(({ step_update }) => step_update).filter((step) => step?.step_type === "tool" && step.state !== "ACTIVE");
  writeFileSync(path.join(folder, `${model}-${round}.json`), JSON.stringify({ answers, events }, null, 1));
  console.log(JSON.stringify({ model, round, ran: events.find(({ event }) => event === "init")?.init.model, seconds: answers.map(({ seconds }) => seconds), status: answers.map(({ status, failed }) => status ?? failed),
    calls: steps.length, errors: steps.filter(({ state }) => state === "ERROR").length, usage: answers.at(-1).usage, used: +((before - after) * 100).toFixed(2), counter }));
  before = after;
}
