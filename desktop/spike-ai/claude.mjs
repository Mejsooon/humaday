// Spike: talks to the unmodified, separately installed Claude Code, without a terminal window.
// Usage: node claude.mjs [--model sonnet] "first message" "second message"
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startHumadayBridge } from "./chatgpt.mjs";

const CLAUDE = path.join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
// The token of the bridge goes through the environment: the arguments of a program can be read by others
const MCP_CONFIG = (url) => JSON.stringify({ mcpServers: { humaday: { type: "http", url, headers: { Authorization: "${HUMADAY_BRIDGE}" } } } });
const SYSTEM = "Rozmawiasz z jedną osobą w programie Humaday, po polsku, krótko i na „Ty”. Dane czytasz i zmieniasz tylko narzędziami Humaday.";

// Without the keys and settings of another Claude, so that the person's own subscription is used
const cleanEnv = ({ authorization }) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDE|ANTHROPIC)/i.test(key))), MCP_CONNECTION_NONBLOCKING: "0", ENABLE_CLAUDEAI_MCP_SERVERS: "false", HUMADAY_BRIDGE: authorization });

export function startClaude({ bridge, model = "sonnet", extra = [], onEvent = () => {} }) {
  const cwd = mkdtempSync(path.join(tmpdir(), "humaday-ai-"));
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", model,
    "--tools", "", "--allowedTools", "mcp__humaday", "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--setting-sources", "", "--strict-mcp-config", "--mcp-config", MCP_CONFIG(bridge.url), "--disable-slash-commands", "--no-chrome", "--no-session-persistence", "--system-prompt", SYSTEM, ...extra];
  const child = spawn(CLAUDE, args, { cwd, env: cleanEnv(bridge), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let waiting = null;
  let rest = "";
  let errors = "";
  child.stderr.on("data", (chunk) => (errors += chunk));
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      onEvent(event);
      if (event.type === "result") waiting?.resolve(event);
    }
  });
  child.on("error", (error) => waiting?.reject(error));
  child.on("exit", (code) => {
    waiting?.reject(new Error(`Claude Code ended (${code}) ${errors.slice(0, 500)}`));
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
  });
  return {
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
  const bridge = await startHumadayBridge();
  const claude = startClaude({ bridge, model, onEvent: (event) => {
    if (event.type === "system" && event.subtype === "init") console.log("tools:", event.tools.length, event.tools.slice(0, 8), "servers:", event.mcp_servers.map(({ name, status }) => `${name}: ${status}`));
    for (const part of event.type === "assistant" ? event.message.content : [])
      if (part.type === "tool_use") console.log(`  ${((Date.now() - asked) / 1000).toFixed(1)} s, tool: ${part.name}`);
    if (event.type === "rate_limit_event") console.log("limit:", event.rate_limit_info);
  } });
  for (const question of questions) {
    asked = Date.now();
    const result = await claude.ask(question);
    console.log(`\n> ${question}\n${result.result}\n[${((Date.now() - asked) / 1000).toFixed(1)} s, turns ${result.num_turns}, denied ${result.permission_denials?.length}, tokens ${JSON.stringify({ in: result.usage.input_tokens, cached: result.usage.cache_read_input_tokens, written: result.usage.cache_creation_input_tokens, out: result.usage.output_tokens })}, API price $${result.total_cost_usd?.toFixed(4)}]`);
  }
  claude.stop();
  bridge.stop();
}
