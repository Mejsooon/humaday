import { expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ value: undefined as string | undefined, delete: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (store.value ? { value: store.value } : undefined), delete: store.delete }) }));

import { pathAfterStart } from "./after-start";

it("the start screens end at the app that waits, once, and only while MCP is on", async () => {
  store.value = "abcdefgh12345678";
  vi.stubEnv("MCP_ENABLED", "");
  expect(await pathAfterStart()).toBe("/dzis");
  vi.stubEnv("MCP_ENABLED", "1");
  expect(await pathAfterStart()).toBe("/polacz?authorization_id=abcdefgh12345678");
  expect(store.delete).toHaveBeenCalledWith("connect-request");
  store.value = "//evil.example";
  expect(await pathAfterStart()).toBe("/dzis");
});
