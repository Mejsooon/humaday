import { request } from "node:http";

import { afterEach, expect, it, vi } from "vitest";

import { startBridge, type Bridge, type Forward } from "./bridge";

const CALL = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "read" } });
const forward = vi.fn<Forward>();
let bridge: Bridge;

afterEach(() => {
  bridge.stop();
  forward.mockReset();
});

const start = async () => {
  forward.mockImplementation(async () => Response.json({ ok: true }));
  bridge = await startBridge(forward);
};
const send = (headers: Record<string, string> = {}, init: RequestInit = {}, url = bridge.url) =>
  fetch(url, { method: "POST", body: CALL, ...init, headers: { authorization: bridge.authorization, ...headers } });

it("answers only the holder of the token, on this computer and not from a web page", async () => {
  await start();
  const { port } = new URL(bridge.url);
  expect(new URL(bridge.url).hostname).toBe("127.0.0.1");
  expect((await send({ authorization: "" })).status).toBe(401);
  expect((await send({ authorization: "Bearer wrong" })).status).toBe(401);
  expect((await send({ authorization: bridge.authorization.replace(/.$/, "!") })).status).toBe(401);
  expect((await send({ origin: "https://example.com" })).status).toBe(401);
  // `fetch` does not let the host be set
  const foreign = await new Promise((resolve) => request({ port, host: "127.0.0.1", path: "/mcp", method: "POST", headers: { host: `evil.example:${port}`, authorization: bridge.authorization } }, (response) => resolve(response.statusCode)).end(CALL));
  expect(foreign).toBe(401);
  expect(forward).not.toHaveBeenCalled();
});

it("takes only JSON sent to /mcp, up to 1 MB", async () => {
  await start();
  expect((await send({}, {}, bridge.url.replace("/mcp", "/"))).status).toBe(404);
  expect((await send({}, { method: "GET", body: undefined })).status).toBe(405);
  expect((await send({}, { body: "not JSON" })).status).toBe(400);
  expect((await send({}, { body: "x".repeat(1_000_001) })).status).toBe(413);
  expect(forward).not.toHaveBeenCalled();
});

it("passes on the message and only the headers of the protocol", async () => {
  await start();
  forward.mockImplementation(async () => new Response("data: 1\n\n", { headers: { "content-type": "text/event-stream", "set-cookie": "a=b", "mcp-session-id": "s" } }));
  const response = await send({ "mcp-protocol-version": "2025-06-18", "mcp-method": "tools/call", "x-humaday-message": "forged", cookie: "forged=1" });
  expect(await response.text()).toBe("data: 1\n\n");
  expect([response.headers.get("set-cookie"), response.headers.get("mcp-session-id")]).toEqual([null, "s"]);
  const [body, headers] = forward.mock.calls[0];
  expect(body).toBe(CALL);
  expect(Object.keys(headers).sort()).toEqual(["accept", "mcp-method", "mcp-protocol-version"]);
});

it("passes on an error of the protocol, which carries the versions that the server knows", async () => {
  await start();
  const error = { jsonrpc: "2.0", id: 7, error: { code: -32022, message: "Unsupported", data: { supported: ["2025-06-18"] } } };
  forward.mockImplementation(async () => Response.json(error, { status: 400 }));
  const response = await send();
  expect([response.status, await response.json()]).toEqual([400, error]);
});

it.each([
  ["the person is signed out", async () => new Response("secret", { status: 401 }), "nie jest zalogowana"],
  ["the server refuses", async () => new Response("secret", { status: 403 }), "nie pozwala"],
  ["the server breaks", async () => new Response("secret", { status: 500 }), "nie odpowiada"],
  ["the answer has ended", async () => Response.json({ error: "secret" }, { status: 404 }), "nie odpowiada"],
  ["a page comes instead", async () => new Response("secret", { headers: { "content-type": "text/html" } }), "nie odpowiada"],
  ["there is no network", async () => { throw new Error("secret"); }, "nie odpowiada"],
])("tells the AI in words when %s", async (_name, answer, text) => {
  await start();
  forward.mockImplementation(answer);
  const response = await send();
  const reply = await response.text();
  expect(response.status).toBe(200);
  expect(reply).not.toContain("secret");
  expect(JSON.parse(reply)).toMatchObject({ id: 7, result: { isError: true, content: [{ type: "text", text: expect.stringContaining(text) }] } });
  const list = await send({}, { body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/list" }) });
  expect(await list.json()).toMatchObject({ id: 8, error: { message: expect.stringContaining(text) } });
  expect((await send({}, { body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) })).status).toBe(502);
});

it("gives up a message in progress when it stops", async () => {
  await start();
  let signal!: AbortSignal;
  forward.mockImplementation((_body, _headers, given) => new Promise(() => (signal = given)));
  const response = send().then(() => "answered", () => "gone");
  await vi.waitFor(() => expect(signal).toBeDefined());
  bridge.stop();
  expect(await response).toBe("gone");
  expect(signal.aborted).toBe(true);
  await expect(send()).rejects.toThrow();
});
