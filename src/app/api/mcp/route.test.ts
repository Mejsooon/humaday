import { generateKeyPairSync, sign } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ getAll: () => [], set: () => {} }) }));

import { GET as metadata } from "@/app/.well-known/oauth-protected-resource/route";
import { proxy } from "@/proxy";
import { POST } from "./route";

// The real libraries and a real signature; only the network of Supabase is made up
const SUPABASE = "http://localhost:54321";
const KEYS = generateKeyPairSync("ec", { namedCurve: "P-256" });
const OTHER_KEYS = generateKeyPairSync("ec", { namedCurve: "P-256" });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USER = "00000000-0000-0000-0000-000000000001";
const APP = "00000000-0000-0000-0000-000000000002";

function tokenOf(claims: object = {}, key = KEYS.privateKey) {
  const body = `${encode({ alg: "ES256", kid: "k1" })}.${encode({ iss: `${SUPABASE}/auth/v1`, sub: USER, aud: "authenticated", role: "authenticated", client_id: APP, exp: Math.floor(Date.now() / 1000) + 600, ...claims })}`;
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

const db = { modules: ["calendar", "habits", "food"], health: true as boolean | null, refusal: null as null | { status: number; message: string }, usage: { ok: true } as object, keysDown: false, sent: [] as { url: string; headers: Headers }[] };
const network = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("jwks")) {
    if (db.keysDown) throw new TypeError("fetch failed");
    return Response.json({ keys: [{ ...KEYS.publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256", use: "sig", key_ops: ["verify"] }] });
  }
  const sent = new Headers(init?.headers);
  db.sent.push({ url, headers: sent });
  if (url.includes("/rpc/use_mcp")) return Response.json(db.usage);
  if (db.refusal) return Response.json({ code: "PT", message: db.refusal.message }, { status: db.refusal.status });
  const isOne = sent.get("accept")?.includes("pgrst.object");
  if (url.includes("/mcp_connections")) return Response.json(isOne ? { read_modules: db.modules } : [{ read_modules: db.modules }]);
  if (url.includes("/profiles")) {
    const profile = { modules: ["odzywianie"], health_consent: db.health, weight_kg: 70, timezone: "Europe/Warsaw" };
    return Response.json(isOne ? profile : [profile]);
  }
  return Response.json(isOne ? null : []);
});

async function rpc(method: string, params: object, token: string | null = tokenOf(), host = "humaday.app") {
  const response = await POST(
    new Request(`https://${host}/api/mcp`, {
      method: "POST",
      headers: { host, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const body = await response.text();
  const line = body.split("\n").find((l) => l.startsWith("data: {"))?.slice(6) ?? body;
  return { response, status: response.status, result: response.status === 200 ? JSON.parse(line).result : null };
}
const read = (module: string, token?: string | null) => rpc("tools/call", { name: "read", arguments: { module } }, token);

beforeEach(() => {
  Object.assign(db, { modules: ["calendar", "habits", "food"], health: true, refusal: null, usage: { ok: true }, keysDown: false, sent: [] });
  vi.stubGlobal("fetch", network);
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const [name, value] of Object.entries({ MCP_ENABLED: "1", MCP_SECRET: "s3cret", NEXT_PUBLIC_SITE_URL: "https://humaday.app", NEXT_PUBLIC_SUPABASE_URL: SUPABASE, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SECRET_KEY: "sk" })) vi.stubEnv(name, value);
});

describe("the switch", () => {
  it.each([["MCP_ENABLED", ""], ["MCP_ENABLED", "0"], ["MCP_SECRET", ""]])("%s = %j: neither address exists", async (name, value) => {
    vi.stubEnv(name, value);
    expect((await read("calendar")).status).toBe(404);
    expect((await metadata(new Request("https://humaday.app/x", { headers: { host: "humaday.app" } }))).status).toBe(404);
    expect(db.sent).toEqual([]);
  });

  it("the old address of the app does not get it", async () => {
    expect((await rpc("tools/list", {}, tokenOf(), "rhytm-v2.vercel.app")).status).toBe(404);
  });
});

describe("who gets in", () => {
  it.each([
    ["nobody", null],
    ["a session of the person", tokenOf({ client_id: undefined })],
    ["a foreign signature", tokenOf({}, OTHER_KEYS.privateKey)],
    ["an expired token", tokenOf({ exp: 1000 })],
    ["another project", tokenOf({ iss: "https://other.supabase.co/auth/v1" })],
    ["not a token", "abc"],
  ])("%s: 401 with the address to connect at, and nothing is read", async (_, token) => {
    const { response, status } = await read("calendar", token);
    expect(status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("https://humaday.app/.well-known/oauth-protected-resource");
    expect(db.sent).toEqual([]);
  });

  it("a disconnected app is told to connect again", async () => {
    db.refusal = { status: 403, message: "app_refused" };
    expect((await read("calendar")).status).toBe(401);
  });

  it("an outage does not break the connection", async () => {
    db.refusal = { status: 500, message: "down" };
    expect((await read("calendar")).status).toBe(503);
  });

  it("the secret goes to the database and never into an answer", async () => {
    const { result } = await read("calendar");
    const own = db.sent.filter(({ url }) => !url.includes("/rpc/use_mcp"));
    expect(own.length).toBeGreaterThan(2);
    for (const { headers } of own) expect(headers.get("x-mcp-secret")).toBe("s3cret");
    expect(JSON.stringify(result)).not.toContain("s3cret");
  });
});

describe("tools", () => {
  it("are only for reading and say so", async () => {
    const { result } = await rpc("tools/list", {});
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["find_foods", "read"]);
    for (const tool of result.tools) expect(tool.annotations.readOnlyHint).toBe(true);
  });

  it("reads a module and starts with the day", async () => {
    const { result } = await read("calendar");
    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toMatch(/^Dziś jest /);
  });

  it("a module outside the consent is refused before any of its data is read", async () => {
    const { result } = await read("money");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("nie udostępniła");
    expect(db.sent.map(({ url }) => new URL(url).pathname).sort()).toEqual(["/rest/v1/mcp_connections", "/rest/v1/profiles"]);
  });

  it("without the consent to health data sleep and food are closed", async () => {
    db.health = false;
    expect((await read("sleep")).result.isError).toBe(true);
    expect((await rpc("tools/call", { name: "find_foods", arguments: { foods: [{ food: "banan", grams: 100 }] } })).result.isError).toBe(true);
    expect((await read("habits")).result.isError).toBeFalsy();
  });

  it("counts foods", async () => {
    const { result } = await rpc("tools/call", { name: "find_foods", arguments: { foods: [{ food: "banan", grams: 100 }] } });
    expect(result.content[0].text).toMatch(/Razem: \d+ kcal/);
  });

  it("stops at the limit of the day", async () => {
    db.usage = { ok: false, reason: "day", used: 5000, max: 5000 };
    const { result } = await read("calendar");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("limit");
  });
});

it("the proxy lets both addresses through, and only these", async () => {
  const pass = async (path: string) => (await proxy(new NextRequest(`https://humaday.app${path}`, { headers: { authorization: `Bearer ${tokenOf()}`, "x-rhytm-version": "9.0.0" } }))).headers.get("x-middleware-next");
  expect(await pass("/api/mcp")).toBe("1");
  expect(await pass("/.well-known/oauth-protected-resource")).toBe("1");
  expect(await pass("/api/mcp/x")).toBeNull();
  expect(await pass("/.well-known/oauth-protected-resource/x")).toBeNull();
});
