// Self-check without any real data: the bridge in front of a pretend Humaday, then both AI programs on it.
// Usage: node bridge-check.mjs [claude] [gemini]
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { startBridge } from "./bridge.mjs";
import { startClaude } from "./claude.mjs";
import { startGemini } from "./gemini.mjs";

const seen = [];
const fake = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const { id, method, params } = JSON.parse(text);
  seen.push(request.headers.authorization);
  const result = { initialize: { protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } },
    "tools/list": { tools: [{ name: "read", description: "Plan na dany dzień", inputSchema: { type: "object", properties: { date: { type: "string" } } } }] },
    "tools/call": { content: [{ type: "text", text: "9:00–9:30 Wizyta u zegarmistrza" }] } }[method];
  if (id === undefined) return response.writeHead(202).end();
  response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...(result ? { result } : { error: { code: -32601, message: "No such method" } }) }));
});
await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
const calls = [];
const bridge = await startBridge({ target: `http://127.0.0.1:${fake.address().port}/`, accessToken: async () => "upstream", onCall: (...call) => calls.push(call.filter(Boolean).join(" ")) });

const send = (headers, options = {}) => fetch(bridge.url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }), ...options }).then(({ status }) => status);
assert.equal(await send({}), 401);
assert.equal(await send({ Authorization: "Bearer wrong" }), 401);
assert.equal(await send({ Authorization: bridge.authorization, Origin: "https://example.com" }), 401);
assert.equal(seen.length, 0);
assert.equal(await send({ Authorization: bridge.authorization }), 200);
assert.equal(await send({ Authorization: bridge.authorization }, { method: "GET", body: undefined }), 405);
assert.deepEqual(new Set(seen), new Set(["Bearer upstream"]));
console.log("bridge: ok");

const START = { claude: startClaude, gemini: startGemini };
await Promise.all(process.argv.slice(2).map(async (name) => {
  const started = Date.now();
  const ai = START[name]({ bridge, onEvent: (event) => {
    if (event.subtype === "init") console.log(name, "tools:", event.tools, event.mcp_servers);
    if (event.step_update?.step_type === "tool" && event.step_update.state !== "ACTIVE") console.log(name, event.step_update.state, JSON.stringify(event.step_update.tool_info).slice(0, 250));
  } });
  try {
    const answer = await ai.ask("Co mam jutro w planie?");
    console.log(name, `${((Date.now() - started) / 1000).toFixed(1)} s:`, answer.result ?? answer.response);
  } catch (error) { console.log(name, "FAILED", error.message); }
  ai.stop();
}));
console.log("calls:", calls);
bridge.stop();
fake.close();
