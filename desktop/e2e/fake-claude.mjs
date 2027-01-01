// Pretends to be Claude Code in tests: node fake-claude.mjs <what our program passes>. FAKE_CLAUDE is a folder: `state`
// says how the sign-in stands, and `runs` collects what was started. The question says what happens
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const folder = process.env.FAKE_CLAUDE;
const args = process.argv.slice(2);
const state = readFileSync(path.join(folder, "state"), "utf8");
const record = (more) => appendFileSync(path.join(folder, "runs"), `${JSON.stringify({ pid: process.pid, args, cwd: process.cwd(), ...more })}\n`);
const write = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const wait = () => setInterval(() => {}, 1000);

if (args[0] === "auth") {
  // A program like the browser, which keeps the output open after this one ends
  const holder = state === "held" ? spawn(process.execPath, ["-e", "setTimeout(() => {}, 25000)"], { stdio: ["ignore", "inherit", "inherit"], detached: true }) : undefined;
  holder?.unref();
  record({ holder: holder?.pid });
  if (args[1] === "status") {
    const loggedIn = state !== "signed-out" && state !== "held";
    write({ loggedIn, email: "person@example.com" });
    process.exitCode = loggedIn ? 0 : 1;
  } else if (state === "signed-out" || state === "held") writeFileSync(path.join(folder, "state"), "ready");
  // The person did not finish in the browser
  else wait();
} else {
  let content = "";
  for await (const line of createInterface({ input: process.stdin })) content = JSON.parse(line).message.content;
  // With files it is a list, and the question comes last
  const files = Array.isArray(content) ? content.slice(0, -1) : undefined;
  const question = files ? content.at(-1).text : content;
  // A program that it starts itself has to end with it
  const helper = process.platform === "win32" && question.includes("wait") ? spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }).pid : undefined;
  record({ question, files, helper });

  const configured = args.includes("--mcp-config") ? JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.humaday : null;
  const send = async (method, params, id = 1) => {
    const authorization = configured.headers.Authorization.replace(/\$\{(\w+)\}/, (_all, name) => process.env[name]);
    const response = await fetch(configured.url, { method: "POST", headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
    return (await response.json()).result;
  };
  const say = (...parts) => {
    write({ type: "stream_event", event: { type: "message_start" } });
    for (const text of parts) write({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  };
  const stop = () => write({ type: "stream_event", event: { type: "message_stop" } });
  const end = (result, error) => {
    if (error) write({ type: "assistant", error, message: { content: [{ type: "text", text: result }] } });
    write({ type: "result", subtype: "success", is_error: Boolean(error), result });
    process.exitCode = error ? 1 : 0;
  };

  const tools = configured ? (await send("tools/list"))?.tools.map(({ name }) => `mcp__humaday__${name}`) : [];
  if (question.includes("foreign")) tools?.push("Bash");
  write({ type: "system", subtype: "init", tools: tools ?? [], mcp_servers: configured ? [{ name: "humaday", status: tools ? "connected" : "failed" }] : [] });
  if (state === "expired") end("Not logged in", "authentication_failed");
  else if (question.includes("limit")) {
    write({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1, rateLimitType: "five_hour" } });
    end("You've hit your limit", "rate_limit");
  } else if (question.includes("wait")) {
    say("Zaraz");
    wait();
  } else if (question.includes("plan")) {
    process.stdout.write("not JSON\n");
    say("Sprawdzam");
    write({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__humaday__read", input: { module: "calendar" } }] } });
    stop();
    const { content } = await send("tools/call", { name: "read", arguments: { module: "calendar" } });
    say("Masz: ", content[0].text);
    stop();
    end(content[0].text);
  } else {
    say("OK");
    stop();
    end("OK");
  }
}
