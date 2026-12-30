// Spike: talks to the unmodified, separately installed Antigravity CLI, without a terminal window.
// Usage: node gemini.mjs [--model "name"] "first message" "second message"
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startHumadayBridge } from "./chatgpt.mjs";

export const AGY = process.env.HUMADAY_AGY ?? path.join(homedir(), "humaday-proba", "agy", "agy.exe");
// Two locks: the agent below gets only the tool that calls MCP servers, and these rules refuse the rest anyway
const lock = (readOnly) => JSON.stringify({ permissions: {
  allow: readOnly ? ["mcp(humaday/read)", "mcp(humaday/find_foods)"] : ["mcp(humaday/*)"],
  deny: [...(readOnly ? ["mcp(humaday/change)", "mcp(humaday/act)", "mcp(humaday/confirm)"] : []), "command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)"],
} });
const SYSTEM = "Rozmawiasz z jedną osobą w programie Humaday, po polsku, krótko i na „Ty”. Dane czytasz i zmieniasz tylko narzędziami Humaday.";

// "finish" is only there because an empty list means "all tools"; the tools for MCP servers are always added
const AGENT = `---
name: humaday
description: Rozmowa o danych w Humaday
tools:
  - finish
---
${SYSTEM} Serwer MCP nazywa się „humaday”.
`;

export function startGemini({ bridge, model = "gemini-helium-low", readOnly = false, extra = [], onEvent = () => {} }) {
  const cwd = mkdtempSync(path.join(tmpdir(), "humaday-ai-"));
  mkdirSync(path.join(cwd, ".agents", "agents"), { recursive: true });
  writeFileSync(path.join(cwd, ".agents", "agents", "humaday.md"), AGENT);
  // Only in this folder, which is deleted at the end, so nothing stays in the person's own settings
  writeFileSync(path.join(cwd, ".agents", "mcp_config.json"), JSON.stringify({ mcpServers: { humaday: { url: bridge.url, headers: { Authorization: bridge.authorization } } } }), { mode: 0o600 });
  const args = ["--agent", "humaday", "--input-format", "stream-json", "--output-format", "stream-json", "--no-server", "--new-project",
    "--disable-slash-commands", "--settings", lock(readOnly), "--model", model, ...extra];
  const child = spawn(AGY, args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let waiting = null;
  let rest = "";
  let errors = "";
  child.stderr.on("data", (chunk) => (errors += chunk));
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter((text) => text.trim())) {
      const event = JSON.parse(line);
      onEvent(event);
      if (event.event === "result") waiting?.resolve(event.result);
    }
  });
  child.on("error", (error) => waiting?.reject(error));
  child.on("exit", (code) => {
    waiting?.reject(new Error(`Antigravity ended (${code}) ${errors.slice(0, 500)}`));
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  return {
    ask: (text) => new Promise((resolve, reject) => {
      waiting = { resolve, reject };
      child.stdin.write(`${JSON.stringify({ event: "user", message: { content: text } })}\n`);
    }),
    stop: () => child.stdin.end(),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const questions = process.argv.slice(2);
  const model = questions[0] === "--model" ? questions.splice(0, 2)[1] : undefined;
  let asked = Date.now();
  const bridge = await startHumadayBridge();
  const gemini = startGemini({ bridge, model, onEvent: (event) => {
    if (process.env.RAW) console.log(`  ${((Date.now() - asked) / 1000).toFixed(1)} s`, JSON.stringify(event).slice(0, 700));
    if (event.event === "init") console.log("agent:", event.init.agent);
    const step = event.step_update;
    if (step?.step_type === "tool") console.log(`  ${((Date.now() - asked) / 1000).toFixed(1)} s, tool: ${step.tool_name} ${step.state} ${step.tool_info?.parameters?.ToolName ?? ""} ${step.tool_info?.error?.message ?? ""}`);
  } });
  for (const question of questions) {
    asked = Date.now();
    const result = await gemini.ask(question);
    console.log(`\n> ${question}\n${result.response}${result.error ?? ""}\n[${((Date.now() - asked) / 1000).toFixed(1)} s, turns ${result.num_turns}, tokens ${JSON.stringify(result.usage)}]`);
  }
  gemini.stop();
  bridge.stop();
}
