import { beforeEach, expect, it, vi } from "vitest";

import { memorySupabase, type Hook } from "@/test-utils/memory-supabase";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { PROGRAM_CLIENT_ID } from "@/features/desktop-ai/consent";
import { disconnectApp } from "./disconnect-action";
import { loadConnections } from "./load-connections";
import { forgetOldApproval } from "./reconnect-action";

const USER = "u1";
const CLAUDE = "11111111-1111-4111-8111-111111111111";
const CLOCK = { timezone: "Europe/Warsaw", today: "2026-11-17" };
const NOW = new Date("2026-11-17T12:00:00Z");
const connection = (o: object = {}) => ({ id: CLAUDE, user_id: USER, client_id: "c1", client_name: "Claude", read_modules: ["calendar", "sport", "habits", "food", "money"], change_modules: ["calendar", "habits"], consent_version: 3, created_at: "2026-11-12T09:00:00Z", ended_at: null, ...o });

const revokeGrant = vi.fn();
function account(rows: object[], profile: object = {}, usage: object[] = [], before?: Hook) {
  const db = memorySupabase({ profiles: [{ user_id: USER, modules: ["odzywianie"], health_consent: true, plan: "free", ...profile }], mcp_connections: rows as Record<string, unknown>[], mcp_usage: usage as Record<string, unknown>[] }, { before });
  const client = Object.assign(db, { auth: { getUser: async () => ({ data: { user: { id: USER } } }), oauth: { revokeGrant } } });
  createClient.mockResolvedValue(client);
  return client as never;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  revokeGrant.mockResolvedValue({ data: {}, error: null });
});

it("shows only open connections and the modules they reach now", async () => {
  // Money was turned off on the account after connecting
  const { apps } = await loadConnections(account([connection(), connection({ id: "old", ended_at: "2026-11-13" }), connection({ id: "other", user_id: "u2" })]), USER, CLOCK, NOW);
  expect(apps).toEqual([{ id: CLAUDE, outdated: false, name: "Claude", read: ["Kalendarz i Dziś", "Sport", "Nawyki i sen", "Odżywianie"], change: ["Kalendarz i Dziś", "Nawyki i sen"], closed: [], needsConsent: false, since: "12.11.2026" }]);
});

it("one given to an older text stays on the list as not working, by the version of its own consent", async () => {
  const program = { id: "program", client_id: PROGRAM_CLIENT_ID, client_name: "Program" };
  const { apps } = await loadConnections(account([connection({ consent_version: 2 }), connection({ ...program, consent_version: 2 }), connection({ ...program, consent_version: 1 })]), USER, CLOCK, NOW);
  expect(apps.map(({ name, outdated }) => [name, outdated])).toEqual([["Claude", true], ["Program", false], ["Program", true]]);
});

it("connecting again forgets only an approval that no longer works", async () => {
  account([connection()]);
  await forgetOldApproval(CLAUDE);
  account([connection({ consent_version: 2, user_id: "u2" })]);
  await forgetOldApproval(CLAUDE);
  expect(revokeGrant).not.toHaveBeenCalled();
  const rows = [connection({ consent_version: 2 })];
  account(rows);
  await forgetOldApproval(CLAUDE);
  expect(revokeGrant.mock.calls).toEqual([[{ clientId: "c1" }]]);
  // It stays on the list until the new consent
  expect(rows[0].ended_at).toBeNull();
});

it("without the consent to health data tells what is closed", async () => {
  const { apps } = await loadConnections(account([connection()], { health_consent: false }), USER, CLOCK, NOW);
  expect(apps[0]).toMatchObject({ read: ["Kalendarz i Dziś", "Nawyki"], change: ["Kalendarz i Dziś", "Nawyki"], closed: ["Sport", "sen", "Odżywianie"], needsConsent: true });
});

it("health data given to the account after connecting stay closed for the app until it is connected again", async () => {
  const read = async (health_consent_at: string) => (await loadConnections(account([connection({ created_at: "2026-11-12T10:00:00Z" })], { health_consent_at }), USER, CLOCK, NOW)).apps[0];
  expect((await read("2026-11-12T09:59:59Z")).closed).toEqual([]);
  expect(await read("2026-11-12T10:00:01Z")).toMatchObject({ read: ["Kalendarz i Dziś", "Nawyki"], closed: ["Sport", "sen", "Odżywianie"], needsConsent: false });
});

it.each([
  ["2026-11-17T00:10:00Z", "dziś"],
  ["2026-11-16T22:30:00Z", "wczoraj"],
])("connected at %s → %s", async (created_at, since) => {
  expect((await loadConnections(account([connection({ created_at })]), USER, CLOCK, NOW)).apps[0].since).toBe(since);
});

it("counts the changes of this month in Polish time", async () => {
  const usage = [["2026-10-31", 9], ["2026-11-01", 2], ["2026-11-17", 4]].map(([day, changes]) => ({ user_id: USER, day, changes }));
  expect(await loadConnections(account([], {}, usage), USER, CLOCK, NOW)).toMatchObject({ used: 6, resetsOn: "1 grudnia" });
  // Already December in Poland
  expect(await loadConnections(account([], {}, usage), USER, CLOCK, new Date("2026-11-30T23:30:00Z"))).toMatchObject({ used: 0, resetsOn: "1 stycznia" });
});

it("a read error throws and is not an empty list", async () => {
  await expect(loadConnections(account([], {}, [], ({ table }) => (table === "mcp_connections" ? "57014" : undefined)), USER, CLOCK, NOW)).rejects.toThrow("57014");
});

it("disconnecting ends the connection first and then takes the approval back", async () => {
  const rows = [connection()];
  account(rows);
  revokeGrant.mockImplementation(async () => (expect(rows[0].ended_at).not.toBeNull(), { data: {}, error: null }));
  expect(await disconnectApp(CLAUDE)).toEqual({ ok: true });
  expect(revokeGrant).toHaveBeenCalledWith({ clientId: "c1" });
  // Again, for example in another window
  expect(await disconnectApp(CLAUDE)).toEqual({ ok: true });
  expect(revokeGrant).toHaveBeenCalledTimes(1);
});

it("an old screen disconnects also the app connected again in another window", async () => {
  const rows = [connection({ ended_at: "2026-11-17T10:00:00Z" }), connection({ id: "new", client_id: "c2" }), connection({ id: "gpt", client_id: "c3", client_name: "ChatGPT" })];
  account(rows);
  expect(await disconnectApp(CLAUDE)).toEqual({ ok: true });
  expect(rows[1].ended_at).not.toBeNull();
  expect(rows[2].ended_at).toBeNull();
  expect(revokeGrant.mock.calls).toEqual([[{ clientId: "c2" }]]);
});

it("is disconnected also when Supabase does not take the approval back", async () => {
  const rows = [connection()];
  account(rows);
  revokeGrant.mockRejectedValue(new Error("down"));
  expect(await disconnectApp(CLAUDE)).toEqual({ ok: true });
  expect(rows[0].ended_at).not.toBeNull();
});

it("does not end a connection of another account, nor say it worked when saving failed", async () => {
  const rows = [connection({ user_id: "u2" })];
  account(rows);
  expect((await disconnectApp(CLAUDE)).ok).toBe(false);
  expect(rows[0].ended_at).toBeNull();
  expect((await disconnectApp("x")).ok).toBe(false);
  account([connection()], {}, [], ({ op }) => (op === "update" ? "57014" : undefined));
  expect((await disconnectApp(CLAUDE)).ok).toBe(false);
  expect(revokeGrant).not.toHaveBeenCalled();
});
