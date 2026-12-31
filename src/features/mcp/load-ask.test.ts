import { beforeEach, expect, it, vi } from "vitest";

import { memorySupabase } from "@/test-utils/memory-supabase";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "humaday.app" }) }));

import { loadAskInClaude } from "./load-ask";

const USER = "11111111-1111-4111-8111-111111111111";
const connection = { id: "c", user_id: USER, client_name: "Claude", consent_version: 3, ended_at: null };
const ask = (rows: object[], user = USER) => loadAskInClaude(memorySupabase({ mcp_connections: rows as Record<string, unknown>[] }) as never, user);

beforeEach(() => {
  for (const [name, value] of Object.entries({ MCP_ENABLED: USER, MCP_SECRET: "s3cret", NEXT_PUBLIC_SITE_URL: "https://humaday.app" })) vi.stubEnv(name, value);
});

it("only an open connection of Claude with the current consent counts", async () => {
  expect(await ask([connection])).toEqual({ connected: true });
  for (const other of [{ ended_at: "2026-12-01" }, { consent_version: 2 }, { client_name: "ChatGPT" }, { user_id: "u2" }]) expect(await ask([{ ...connection, ...other }])).toEqual({ connected: false });
});

it("there is no ask mode where MCP is off", async () => {
  expect(await ask([connection], "22222222-2222-4222-8222-222222222222")).toBeNull();
  vi.stubEnv("MCP_ENABLED", "");
  expect(await ask([connection])).toBeNull();
});
