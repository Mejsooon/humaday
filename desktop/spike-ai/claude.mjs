// Spike: talks to the unmodified, separately installed Claude Code, without a terminal window.
// Usage: node claude.mjs [--model sonnet] "first message" "second message"
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CLAUDE = path.join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
// The name Claude Code gives to the connector added on claude.ai as "Humaday MCP"
export const SERVER = "claude_ai_Humaday_MCP";
// Claude Code also loads every other connector of the person's claude.ai account. Only the address keeps them out: the
// name of a connector is not matched here
const ONLY_HUMADAY = JSON.stringify({ allowedMcpServers: [{ serverUrl: "https://humaday.app/*" }] });
const SYSTEM = "Rozmawiasz z jedną osobą w programie Humaday, po polsku, krótko i na „Ty”. Dane czytasz i zmieniasz tylko narzędziami Humaday.";

// Without the keys and settings of another Claude, so that the person's own subscription is used
const cleanEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDE|ANTHROPIC)/i.test(key))), MCP_CONNECTION_NONBLOCKING: "0" });

export function startClaude({ model = "sonnet", server = SERVER, extra = [], onEvent = () => {} } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), "humaday-ai-"));
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", model,
    "--tools", "", "--allowedTools", `mcp__${server}`, "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--setting-sources", "", "--settings", ONLY_HUMADAY, "--disable-slash-commands", "--no-chrome", "--no-session-persistence", "--system-prompt", SYSTEM, ...extra];
  const child = spawn(CLAUDE, args, { cwd, env: cleanEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let waiting = null;
  let rest = "";
  let errors = "";
  const answers = new Map();
  child.stderr.on("data", (chunk) => (errors += chunk));
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      onEvent(event);
      if (event.type === "result") waiting?.resolve(event);
      if (event.type === "control_response") answers.get(event.response.request_id)?.(event.response);
    }
  });
  child.on("error", (error) => waiting?.reject(error));
  child.on("exit", (code) => {
    waiting?.reject(new Error(`Claude Code ended (${code}) ${errors.slice(0, 500)}`));
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  const control = (request) => new Promise((resolve) => {
    const request_id = randomUUID();
    answers.set(request_id, resolve);
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id, request })}\n`);
  });
  return {
    // Claude Code remembers "needs auth" for a connector and does not look again by itself, even after the person has
    // connected it on claude.ai. This also makes the first question wait for the connection
    connect: () => control({ subtype: "mcp_reconnect", serverName: "claude.ai Humaday MCP" }),
    ask: (text) => new Promise((resolve, reject) => {
      waiting = { resolve, reject };
      child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`);
    }),
    stop: () => child.stdin.end(),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const questions = process.argv.slice(2);
  const model = questions[0] === "--model" ? questions.splice(0, 2)[1] : undefined;
  let asked = 0;
  const claude = startClaude({ model, onEvent: (event) => {
    if (event.type === "system" && event.subtype === "init") console.log("tools:", event.tools.length, event.tools.slice(0, 8), "servers:", event.mcp_servers.map(({ name, status }) => `${name}: ${status}`));
    for (const part of event.type === "assistant" ? event.message.content : [])
      if (part.type === "tool_use") console.log(`  ${((Date.now() - asked) / 1000).toFixed(1)} s, tool: ${part.name}`);
    if (event.type === "rate_limit_event") console.log("limit:", event.rate_limit_info);
  } });
  const started = Date.now();
  const { subtype, error } = await claude.connect();
  console.log(`connected: ${subtype} ${error ?? ""} after ${((Date.now() - started) / 1000).toFixed(1)} s`);
  for (const question of questions) {
    asked = Date.now();
    const result = await claude.ask(question);
    console.log(`\n> ${question}\n${result.result}\n[${((Date.now() - asked) / 1000).toFixed(1)} s, turns ${result.num_turns}, denied ${result.permission_denials?.length}, tokens ${JSON.stringify({ in: result.usage.input_tokens, cached: result.usage.cache_read_input_tokens, written: result.usage.cache_creation_input_tokens, out: result.usage.output_tokens })}, API price $${result.total_cost_usd?.toFixed(4)}]`);
  }
  claude.stop();
}
