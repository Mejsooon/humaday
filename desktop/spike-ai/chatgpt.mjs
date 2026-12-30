// Spike: "Sign in with ChatGPT" for a private local project. Our program holds both tokens and carries every tool call
// to Humaday itself, so the model has no other tools at all.
// Usage: node chatgpt.mjs login-humaday | login-chatgpt | logout | models | ask [--model slug] "first" "second"
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startBridge } from "./bridge.mjs";

const MCP = "https://humaday.app/api/mcp";
const PORT = 8123;
const API = "https://api.openai.com/v1";
const OPENAI = "https://auth.openai.com/api/accounts";
const SYSTEM = "Rozmawiasz z jedną osobą w programie Humaday, po polsku, krótko i na „Ty”. Dane czytasz i zmieniasz tylko narzędziami Humaday.";
// shortcut: a plain file outside the repository, a released program would encrypt it with safeStorage
const FILE = path.join(homedir(), "humaday-proba", "tokens.json");

const load = () => { try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return {}; } };
const save = (part) => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify({ ...load(), ...part }), { mode: 0o600 }); };
const random = () => randomBytes(32).toString("base64url");
const openBrowser = (url) => spawn("rundll32", ["url.dll,FileProtocolHandler", url], { windowsHide: true });

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${new URL(url).pathname}: ${response.status} ${(await response.text()).slice(0, 400)}`);
  return response.json();
}
const form = (values) => ({ method: "POST", body: new URLSearchParams(values) });

// The browser comes back to this computer with a code. Checks that it is the answer to this very attempt
function waitForCode(pathname, state) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Nobody finished signing in within 30 minutes")), 30 * 60_000);
    const server = createServer((request, response) => {
      const url = new URL(request.url, `http://127.0.0.1:${PORT}`);
      if (url.pathname !== pathname) return response.writeHead(404).end();
      const fine = url.searchParams.get("state") === state && url.searchParams.has("code");
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(fine ? "Gotowe. Możesz zamknąć tę kartę." : "Nie udało się. Wróć do rozmowy.");
      finish(fine ? null : new Error(`Sign-in refused: ${url.searchParams.get("error") ?? "wrong state"}`), url.searchParams);
    });
    const finish = (error, value) => { clearTimeout(timer); server.close(); if (error) reject(error); else resolve(value); };
    server.on("error", reject);
    server.listen(PORT, "127.0.0.1");
  });
}

async function signIn({ authorize, token, pathname, params }) {
  const [verifier, state] = [random(), random()];
  const redirect_uri = `http://127.0.0.1:${PORT}${pathname}`;
  const url = new URL(authorize);
  url.search = new URLSearchParams({ response_type: "code", redirect_uri, state, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url"), ...params }).toString();
  const answer = waitForCode(pathname, state);
  openBrowser(url.href);
  const found = await answer;
  const client_id = found.get("client_id") ?? params.client_id;
  const tokens = await json(token, form({ grant_type: "authorization_code", client_id, code: found.get("code"), code_verifier: verifier, redirect_uri, resource: params.resource }));
  return { ...tokens, client_id, expiresAt: Date.now() + tokens.expires_in * 1000 };
}

async function humadayServer() {
  const { authorization_servers: [issuer] } = await json("https://humaday.app/.well-known/oauth-protected-resource");
  const { origin, pathname } = new URL(issuer);
  return json(`${origin}/.well-known/oauth-authorization-server${pathname}`);
}

async function loginHumaday() {
  const server = await humadayServer();
  const { client_id } = await json(server.registration_endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Humaday Desktop (próba)", redirect_uris: [`http://127.0.0.1:${PORT}/humaday/callback`], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) });
  save({ humaday: await signIn({ authorize: server.authorization_endpoint, token: server.token_endpoint, pathname: "/humaday/callback", params: { client_id, resource: MCP } }) });
}

async function loginChatgpt() {
  const host = load().host ?? `urn:uuid:${randomUUID()}`;
  save({ host });
  const nonce = random();
  const chatgpt = await signIn({ authorize: `${OPENAI}/authorize`, token: `${OPENAI}/oauth/token`, pathname: "/auth/callback", params: { client_id: "dynamic_agent_client", agent_name_hint: "Humaday (próba)", ext_agent_host_id: host, scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct", resource: API, nonce } });
  // shortcut: the signature is not checked, because the token came straight from OpenAI. Check it before a release
  if (JSON.parse(Buffer.from(chatgpt.id_token.split(".")[1], "base64url")).nonce !== nonce) throw new Error("Wrong nonce");
  if (!chatgpt.scope?.split(" ").includes("chatgpt.tokens.use.direct")) throw new Error(`Plan usage not granted: ${chatgpt.scope}`);
  save({ chatgpt });
}

async function accessToken(name) {
  const saved = load()[name];
  if (!saved) throw new Error(`First: login-${name}`);
  if (Date.now() < saved.expiresAt - 60_000) return saved.access_token;
  const url = name === "chatgpt" ? `${OPENAI}/oauth/token` : (await humadayServer()).token_endpoint;
  const fresh = await json(url, form({ grant_type: "refresh_token", client_id: saved.client_id, refresh_token: saved.refresh_token, ...(name === "chatgpt" ? { resource: API } : {}) }));
  save({ [name]: { ...saved, ...fresh, expiresAt: Date.now() + fresh.expires_in * 1000 } });
  return fresh.access_token;
}

// The bridge to the real Humaday, for the AI programs that keep their own sign-in
export const startHumadayBridge = (options) => startBridge({ target: MCP, accessToken: () => accessToken("humaday"), ...options });

let calls = 0;
async function mcp(method, params = {}) {
  const response = await fetch(MCP, { method: "POST", headers: { Authorization: `Bearer ${await accessToken("humaday")}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++calls, method, params }) });
  const text = await response.text();
  if (!response.ok) throw new Error(`Humaday ${method}: ${response.status}`);
  const body = JSON.parse(response.headers.get("content-type")?.includes("event-stream") ? text.split("\n").findLast((line) => line.startsWith("data:")).slice(5) : text);
  if (body.error) throw new Error(`Humaday ${method}: ${body.error.message}`);
  return body.result;
}

async function respond(body) {
  const response = await fetch(`${API}/responses`, { method: "POST", headers: { Authorization: `Bearer ${await accessToken("chatgpt")}`, "Content-Type": "application/json" }, body: JSON.stringify({ ...body, store: false, stream: true }) });
  if (!response.ok) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 600)}`);
  let rest = "";
  const output = [];
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines.filter((text) => text.startsWith("data: {"))) {
      const event = JSON.parse(line.slice(6));
      if (event.type === "response.output_item.done") output.push(event.item);
      if (event.type === "response.failed" || event.type === "error") throw new Error(`OpenAI: ${JSON.stringify(event.response?.error ?? event).slice(0, 400)}`);
      if (event.type === "response.completed") return { output, usage: event.response.usage };
    }
  }
  throw new Error("OpenAI: the stream ended too early");
}

export async function startChatgpt({ model = "gpt-6-luna", onTool = () => {} } = {}) {
  const { instructions } = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "humaday-spike", version: "0" } });
  const { tools } = await mcp("tools/list");
  const names = new Set(tools.map(({ name }) => name));
  const input = [];
  return {
    tools: [...names],
    async ask(question) {
      input.push({ role: "user", content: question });
      const usage = { in: 0, cached: 0, out: 0 };
      for (let step = 0; step < 12; step++) {
        const { output, usage: used } = await respond({
          model, input, instructions: `${SYSTEM}\n\n${instructions ?? ""}`, include: ["reasoning.encrypted_content"],
          tools: [{ type: "namespace", name: "humaday", description: "Plan i dane tej osoby w Humaday", tools: tools.map(({ name, description, inputSchema }) => ({ type: "function", name, description, parameters: inputSchema, strict: false })) }],
        });
        usage.in += used.input_tokens; usage.cached += used.input_tokens_details?.cached_tokens ?? 0; usage.out += used.output_tokens;
        input.push(...output);
        const wanted = output.filter(({ type }) => type === "function_call");
        if (wanted.length === 0) return { text: output.filter(({ type }) => type === "message").flatMap(({ content }) => content.map(({ text }) => text)).join("\n"), usage, steps: step + 1 };
        for (const call of wanted) {
          onTool(call.name);
          // Only what Humaday listed, whatever the model asks for
          const result = names.has(call.name) ? await mcp("tools/call", { name: call.name, arguments: JSON.parse(call.arguments) }).catch((error) => ({ content: [{ text: error.message }] })) : { content: [{ text: "No such tool" }] };
          input.push({ type: "function_call_output", call_id: call.call_id, output: result.content.map(({ text }) => text).join("\n") });
        }
      }
      throw new Error("Too many steps");
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "login-humaday") await loginHumaday().then(() => console.log("Humaday: connected"));
  else if (command === "login-chatgpt") await loginChatgpt().then(() => console.log("ChatGPT: signed in, plan usage granted"));
  else if (command === "models") console.log((await json(`${API}/models`, { headers: { Authorization: `Bearer ${await accessToken("chatgpt")}` } })).models.filter(({ visibility }) => visibility === "list").map(({ slug }) => slug));
  else if (command === "logout") {
    const { chatgpt } = load();
    if (chatgpt) {
      const { revocation_endpoint } = await json("https://auth.openai.com/.well-known/openid-configuration");
      const { status } = await fetch(revocation_endpoint, form({ token: chatgpt.refresh_token, token_type_hint: "refresh_token", client_id: chatgpt.client_id }));
      console.log("ChatGPT session ended:", status);
    }
    rmSync(FILE, { force: true });
  } else if (command === "ask") {
    const model = rest[0] === "--model" ? rest.splice(0, 2)[1] : undefined;
    let asked = Date.now();
    const seconds = () => ((Date.now() - asked) / 1000).toFixed(1);
    const chat = await startChatgpt({ model, onTool: (name) => console.log(`  ${seconds()} s, tool: ${name}`) });
    console.log("tools:", chat.tools, `ready after ${seconds()} s`);
    for (const question of rest) {
      asked = Date.now();
      const { text, usage, steps } = await chat.ask(question);
      console.log(`\n> ${question}\n${text}\n[${seconds()} s, steps ${steps}, tokens ${JSON.stringify(usage)}]`);
    }
  } else console.log("login-humaday | login-chatgpt | logout | models | ask");
}
