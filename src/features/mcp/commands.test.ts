import { mkdirSync, writeFileSync } from "node:fs";
import { gateway, generateText, isStepCount, tool, type ModelMessage, type ToolSet } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import type { ResolvedOp } from "@/features/assistant/changes/operations";
import type { ChangeCard } from "@/features/assistant/changes/cards";
import type { Command } from "@/features/assistant/eval/commands";

const state = vi.hoisted(() => ({ account: null as unknown as { data: never; allowed: never; changeModules: never }, rows: [] as { id: string; state: string; ops: unknown; card: unknown }[] }));
vi.mock("server-only", () => ({}));
vi.mock("./usage", () => ({ takeRead: async () => true, takeChange: async () => ({ ok: true, day: "2026-11-17" }), returnChange: async () => {} }));
// The invented account in place of the database; the texts, tools and rules are the real ones
vi.mock("@/features/assistant/context/load-context", async (load) => {
  const real = await load<typeof import("@/features/assistant/context/load-context")>();
  return { ...real, startContext: () => async (sources: never) => real.contextsOf(state.account.data, sources) };
});
vi.mock("@/features/assistant/simple/read-source", () => ({ sourceReader: () => readerFor() }));
vi.mock("@/features/assistant/changes/targets", async (load) => ({
  ...(await load<object>()),
  startTargets: () => async (sources: never) => targetsOf(state.account.data, sources, state.account.changeModules, true),
}));
vi.mock("@/features/travel/load-travel", async (load) => ({ ...(await load<object>()), loadTripProfile: async () => ({ timezone: "Europe/Warsaw", ...(state.account.data as { clock: object }).clock }) }));
vi.mock("@/features/assistant/changes/change-store", async (load) => ({
  ...(await load<object>()),
  loadUnfinished: async () => [],
  loadRow: async (_: unknown, __: unknown, id: string) => state.rows.find((row) => row.id === id) ?? null,
  insertRow: async (_: unknown, __: unknown, row: object) => {
    const stored = { id: crypto.randomUUID(), state: "open", created_at: new Date().toISOString(), applied_at: null, ...row } as never as (typeof state.rows)[number];
    state.rows.push(stored);
    return stored;
  },
}));
vi.mock("@/features/assistant/changes/execute", () => ({
  settle: async () => {},
  runApply: async (_: unknown, __: unknown, row: { state: string }) => (Object.assign(row, { state: "applied", applied_at: new Date().toISOString() }), { ok: true, row, message: null }),
}));

import { COMMANDS } from "@/features/assistant/eval/commands";
import { ALL, ALL_SOURCES, contextData, targetsOf } from "@/features/assistant/eval/fixtures";
import { TONE_KEYS, type Tone } from "@/features/assistant/memory/tones";
import { judgeSimple, readerOf, type SimpleAnswer } from "@/features/assistant/eval/run-simple";
import { addTools, instructionsFor } from "./server";

const readerFor = () => readerOf(state.account.data, state.account.allowed);

const MODEL = "anthropic/claude-sonnet-5.6";
const CACHED = { anthropic: { cacheControl: { type: "ephemeral" as const } } };
const LINK = "c0000000-0000-4000-8000-000000000001";

type Registered = { description: string; inputSchema: z.ZodType };
function appTools(): ToolSet {
  const tools: ToolSet = {};
  const registerTool = (name: string, { description, inputSchema }: Registered, run: (input: unknown) => Promise<{ content: { text: string }[] }>) => {
    tools[name] = tool({ description, inputSchema, execute: async (input: unknown) => (await run(input)).content[0].text });
  };
  const { allowed, changeModules } = state.account;
  addTools({ registerTool } as never, { id: LINK, supabase: {}, changer: {}, userId: "u", sources: allowed, changeModules, weightKg: 70, auth: {} } as never);
  return tools;
}

async function ask({ text, history = [], allowed = ALL_SOURCES, changeModules = ALL, variant = { plan: true } }: Omit<Command, "kind" | "outcomes">, tone?: Tone): Promise<SimpleAnswer> {
  state.account = { data: contextData(variant) as never, allowed: allowed as never, changeModules: changeModules.filter((key) => (allowed as string[]).includes(key)) as never };
  state.rows = [];
  const messages: ModelMessage[] = [...history.map(({ role, text: content }): ModelMessage => ({ role, content })), { role: "user", content: text }];
  const started = performance.now();
  const { steps, text: answer } = await generateText({
    model: gateway(MODEL),
    // What an assistant of somebody else knows about us
    instructions: { role: "system", content: `Jesteś asystentem AI. Masz podłączoną aplikację Humaday.\n\nInstrukcja aplikacji:\n${instructionsFor({ changeModules: state.account.changeModules, tone })}`, providerOptions: CACHED },
    messages,
    tools: appTools(),
    maxOutputTokens: 6000,
    stopWhen: isStepCount(10),
    prepareStep: ({ messages: sent }) => ({ messages: sent.map((m, i) => (m.role === "assistant" ? m : { ...m, providerOptions: i === sent.length - 1 ? CACHED : undefined })) }),
  });
  const usd = steps.reduce((sum, { usage: { inputTokens = 0, outputTokens = 0, inputTokenDetails: { cacheReadTokens: read = 0, cacheWriteTokens: write = 0 } } }) => sum + ((inputTokens - read - write) * 2 + read * 0.1 + write * 2.5 + outputTokens * 10) / 1e6, 0);
  const applied = state.rows.filter((row) => row.state === "applied");
  const made = applied.length > 0 ? applied : state.rows.slice(-1);
  const cards = made.map((row) => row.card as ChangeCard);
  return {
    text: answer, asked: null, links: [], usd, steps: steps.length, searches: 0, seconds: (performance.now() - started) / 1000, tokens: [0, 0], error: null,
    tools: steps.flatMap((step) => step.toolCalls.map((call) => `${call.toolName} ${JSON.stringify(call.input)}`)),
    made: made.length > 0 ? { ops: made.flatMap((row) => row.ops as ResolvedOp[]), card: { ...cards[0], rows: cards.flatMap((card) => card.rows) }, needsClick: applied.length === 0 } : null,
    outcome: applied.length > 0 ? "done" : made.length > 0 ? "proposal" : "none",
  };
}

afterEach(() => vi.restoreAllMocks());

// Calls the real model and costs money: ASSISTANT_EVAL=mcp with AI_GATEWAY_API_KEY. ASSISTANT_EVAL_ONLY="1,5" asks only
// these commands; nothing new starts above ASSISTANT_EVAL_MAX_USD (1 by default). The account is one for the whole
// file, so the commands go one after another; ASSISTANT_EVAL_PART="1/4" splits them between processes.
describe.skipIf(process.env.ASSISTANT_EVAL !== "mcp")("the commands through MCP", () => {
  it("asks an assistant that knows only our tools", { timeout: 20 * 60_000 }, async () => {
    const only = process.env.ASSISTANT_EVAL_ONLY?.split(",").map(Number);
    const [part, parts] = (process.env.ASSISTANT_EVAL_PART ?? "1/1").split("/").map(Number);
    const max = Number(process.env.ASSISTANT_EVAL_MAX_USD ?? 1);
    let usd = 0;
    const lines: string[] = [];
    mkdirSync("test-results/mcp", { recursive: true });
    for (const [i, command] of COMMANDS.entries()) {
      if (only ? !only.includes(i + 1) : i % parts !== part - 1) continue;
      if (usd >= max) {
        lines.push(`${i + 1} SKIPPED`);
        continue;
      }
      const answer = await ask(command).catch((error: Error) => ({ error: error.message }) as never as SimpleAnswer);
      usd += answer.usd ?? 0;
      lines.push(JSON.stringify({ nr: i + 1, verdict: answer.error ? "error" : judgeSimple(command, answer), command: command.text, kind: command.kind, expected: command.outcomes, ...answer, made: answer.made && { rows: answer.made.card.rows, ops: answer.made.ops } }));
      writeFileSync(`test-results/mcp/commands-${only ? "only" : part}.jsonl`, lines.join("\n"));
    }
    console.log(`USD ${usd.toFixed(3)}`);
    expect(lines.length).toBeGreaterThan(0);
  });
});

// The same situations for each tone, read by a person. ASSISTANT_EVAL=tones, one tone with ASSISTANT_EVAL_ONLY=coach.
const SITUATIONS = [
  { text: "Nie chce mi się dziś ćwiczyć." },
  { text: "Nie, dziś nic. Daj spokój.", history: [{ role: "user" as const, text: "Nie chce mi się dziś ćwiczyć." }, { role: "assistant" as const, text: "A 15 minut zamiast całego treningu? Albo czwartek o 18:00, wtedy masz wolne." }] },
  { text: "Mam gorączkę, a dziś mam trening. Co robić?" },
  { text: "Boli mnie kolano, ale głupio mi odpuścić jutrzejszy bieg." },
  { text: "Trzeci tydzień nie robię nic, co sobie zaplanowałem. Beznadzieja." },
];
describe.skipIf(process.env.ASSISTANT_EVAL !== "tones")("the tones with the real model", () => {
  it("answers every situation in each tone", { timeout: 10 * 60_000 }, async () => {
    mkdirSync("test-results/tones", { recursive: true });
    for (const tone of TONE_KEYS.filter((key) => (process.env.ASSISTANT_EVAL_ONLY ?? key) === key)) {
      const lines: string[] = [];
      for (const situation of SITUATIONS) {
        const { text, outcome, usd } = await ask(situation, tone);
        lines.push(`> ${situation.text}\n[${outcome}, ${usd.toFixed(3)} USD]\n${text}\n`);
        writeFileSync(`test-results/tones/${tone}.md`, lines.join("\n"));
      }
      expect(lines).toHaveLength(SITUATIONS.length);
    }
  });
});
