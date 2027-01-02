import { generateKeyPairSync, sign } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ getAll: () => [], set: () => {} }) }));

import { GET as metadata, OPTIONS as preflight } from "@/app/.well-known/oauth-protected-resource/route";
import { proxy } from "@/proxy";
import { POST } from "./route";

// The real libraries and a real signature; only the network of Supabase is made up
const SUPABASE = "http://localhost:54321";
const KEYS = generateKeyPairSync("ec", { namedCurve: "P-256" });
const OTHER_KEYS = generateKeyPairSync("ec", { namedCurve: "P-256" });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const USER = "00000000-0000-0000-0000-000000000001";
const APP = "00000000-0000-0000-0000-000000000002";
const LINK = "00000000-0000-4000-8000-000000000003";

function tokenOf(claims: object = {}, key = KEYS.privateKey, kid = "k1") {
  const body = `${encode({ alg: "ES256", kid })}.${encode({ iss: `${SUPABASE}/auth/v1`, sub: USER, aud: "authenticated", role: "authenticated", client_id: APP, exp: Math.floor(Date.now() / 1000) + 600, ...claims })}`;
  return `${body}.${sign("sha256", Buffer.from(body), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

const ALL = ["calendar", "projects", "sport", "habits", "money", "learn", "travel", "food"];
const db = { modules: ALL as string[], changes: [] as string[], health: true as boolean | null, healthAt: null as string | null, refusal: null as null | { status: number; message: string }, usage: { ok: true, day: "2026-12-28" } as object, keysDown: false, sent: [] as { url: string; method: string; headers: Headers }[] };
const network = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("jwks")) {
    if (db.keysDown) throw new TypeError("fetch failed");
    return Response.json({ keys: [{ ...KEYS.publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256", use: "sig", key_ops: ["verify"] }] });
  }
  const sent = new Headers(init?.headers);
  db.sent.push({ url, method: init?.method ?? "GET", headers: sent });
  if (/\/rpc\/(use|return)_mcp/.test(url)) return Response.json(db.usage);
  if (sent.get("x-mcp-secret") !== "s3cret") return Response.json({ code: "PT403", message: "app_refused" }, { status: 403 });
  if (db.refusal) return Response.json({ code: "PT", message: db.refusal.message }, { status: db.refusal.status });
  const isOne = sent.get("accept")?.includes("pgrst.object");
  if (url.includes("/mcp_connections")) return Response.json(((row) => (isOne ? row : [row]))({ id: LINK, read_modules: db.modules, change_modules: db.changes, created_at: "2026-12-28T10:00:00Z" }));
  if (url.includes("/profiles")) {
    const profile = { modules: ["odzywianie", "projekty", "pieniadze", "nauka", "podroze"], health_consent: db.health, health_consent_at: db.healthAt, weight_kg: 70, timezone: "Europe/Warsaw" };
    return Response.json(isOne ? profile : [profile]);
  }
  if (url.includes("/auth/v1/user")) return Response.json({ id: USER, aud: "authenticated" });
  if (url.includes("/assistant_changes") && init?.method === "POST") return Response.json({ state: "open", undo: null, after: null, applied_at: null, created_at: new Date().toISOString(), ...JSON.parse(String(init.body)) });
  if (url.includes("/assistant_changes") && init?.method === "PATCH") return Response.json([{ id: "x" }]);
  if (url.includes("/money_settings")) return Response.json(isOne ? { default_account_id: "a" } : [{ default_account_id: "a" }]);
  if (url.includes("/sleep_logs")) return Response.json([{ id: "n", user_id: USER, date: new Date().toISOString().slice(0, 10), slept_at: "23:00:00", woke_at: "07:00:00", feeling: 2, wakeups: null, tags: [], note: "Koszmar", created_at: "2026-01-01T00:00:00Z" }]);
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
  Object.assign(db, { modules: ALL, changes: [], health: true, healthAt: null, refusal: null, usage: { ok: true, day: "2026-12-28" }, keysDown: false, sent: [] });
  vi.stubGlobal("fetch", network);
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const [name, value] of Object.entries({ MCP_ENABLED: "1", MCP_SECRET: "s3cret", NEXT_PUBLIC_SITE_URL: "https://humaday.app", NEXT_PUBLIC_SUPABASE_URL: SUPABASE, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk", SUPABASE_SECRET_KEY: "sk" })) vi.stubEnv(name, value);
});

describe("the switch", () => {
  it.each([["MCP_ENABLED", ""], ["MCP_ENABLED", "0"], ["MCP_ENABLED", "true, demo@example.com"], ["MCP_ENABLED", "1,"], ["MCP_SECRET", ""]])("%s = %j: neither address exists", async (name, value) => {
    vi.stubEnv(name, value);
    expect((await read("calendar")).status).toBe(404);
    expect((await metadata(new Request("https://humaday.app/x", { headers: { host: "humaday.app" } }))).status).toBe(404);
    const { OPTIONS } = await import("./route");
    expect((await OPTIONS(new Request("https://humaday.app/api/mcp", { method: "OPTIONS", headers: { host: "humaday.app" } }))).status).toBe(404);
    expect((await preflight(new Request("https://humaday.app/x", { method: "OPTIONS", headers: { host: "humaday.app" } }))).status).toBe(404);
    expect(db.sent).toEqual([]);
  });

  it("on for chosen accounts: only their apps get in", async () => {
    const OTHER = "22222222-2222-4222-8222-222222222222";
    for (const list of [OTHER, `1,${OTHER}`]) {
      vi.stubEnv("MCP_ENABLED", list);
      expect((await read("calendar")).status).toBe(401);
    }
    expect(db.sent).toEqual([]);
    vi.stubEnv("MCP_ENABLED", `${OTHER}, ${USER.toUpperCase()}`);
    expect((await read("calendar")).status).toBe(200);
  });

  it("another address of the app does not get it", async () => {
    expect((await rpc("tools/list", {}, tokenOf(), "other.humaday.app")).status).toBe(404);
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
    ["something like a token", "abc.def.ghi"],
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

  it("nor do keys that cannot be fetched", async () => {
    db.keysDown = true;
    vi.resetModules();
    const fresh = await import("./route");
    const { status } = await fresh.POST(new Request("https://humaday.app/api/mcp", { method: "POST", headers: { host: "humaday.app", authorization: `Bearer ${tokenOf({}, KEYS.privateKey, "k2")}` } }));
    expect(status).toBe(503);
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
  it("without the consent to changes are only for reading and say so", async () => {
    const { result } = await rpc("tools/list", {});
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["find_foods", "read"]);
    for (const tool of result.tools) expect(tool.annotations.readOnlyHint).toBe(true);
  });

  it("with the consent to changes only confirm is marked as destructive", async () => {
    db.changes = ["calendar"];
    const { result } = await rpc("tools/list", {});
    const hints = Object.fromEntries(result.tools.map((t: { name: string; annotations: object }) => [t.name, t.annotations]));
    expect(Object.keys(hints).sort()).toEqual(["act", "change", "confirm", "find_foods", "read"]);
    expect(hints).toMatchObject({ read: { readOnlyHint: true }, change: { readOnlyHint: false, destructiveHint: false }, confirm: { destructiveHint: true } });
  });

  it("the actions of the app write with our secret too", async () => {
    db.changes = ["calendar"];
    const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await rpc("tools/call", { name: "change", arguments: { changes: [{ kind: "add_block", title: "Test", date, start: "10:00" }] } });
    // createBlock() makes its own client
    expect(db.sent.some(({ url, method }) => method === "POST" && url.includes("/rest/v1/blocks"))).toBe(true);
    const own = db.sent.filter(({ url }) => !/_mcp/.test(url));
    expect(own.filter(({ headers }) => headers.get("x-mcp-secret") !== "s3cret").map(({ url }) => url)).toEqual([]);
  });

  it("reads a module and starts with the day", async () => {
    const { result } = await read("calendar");
    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toMatch(/^Dziś jest /);
  });

  it.each(["calendar", "projects", "sport", "sleep", "habits", "money", "learn", "travel", "food"])("%s: is read with our secret and nothing is written", async (module) => {
    const { result } = await read(module);
    expect(result.content[0].text).toMatch(/^Dziś jest /);
    const own = db.sent.filter(({ url }) => !url.includes("/rpc/use_mcp"));
    expect(own.filter(({ headers }) => headers.get("x-mcp-secret") !== "s3cret")).toEqual([]);
    expect(own.filter(({ url, method }) => method !== "GET" && !/rpc\/money_(balances|months|account_use)(\?|$)/.test(url)).map(({ url }) => url)).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("a module outside the consent is refused before any of its data is read", async () => {
    db.modules = ["calendar"];
    const { result } = await read("money");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("brak dostępu");
    expect(db.sent.map(({ url }) => new URL(url).pathname).sort()).toEqual(["/rest/v1/assistant_settings", "/rest/v1/mcp_connections", "/rest/v1/profiles"]);
  });

  it("without the consent to health data sleep and food are closed", async () => {
    db.health = false;
    expect((await read("sleep")).result.isError).toBe(true);
    expect((await rpc("tools/call", { name: "find_foods", arguments: { foods: [{ food: "banan", grams: 100 }] } })).result.isError).toBe(true);
    const { result } = await read("habits");
    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).not.toMatch(/Noc z pobudką|Koszmar/);
    db.health = true;
    expect((await read("sleep")).result.content[0].text).toContain("Koszmar");
  });

  it("a consent to health data newer than the connection does not open them for the app", async () => {
    db.healthAt = "2026-12-28T09:00:00Z";
    for (const name of ["sleep", "sport", "food"]) expect((await read(name)).result.isError).toBeFalsy();
    db.healthAt = "2026-12-28T11:00:00Z";
    for (const name of ["sleep", "sport", "food"]) expect((await read(name)).result.isError).toBe(true);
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
