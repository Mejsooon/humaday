import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { memorySupabase, type Hook } from "@/test-utils/memory-supabase";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { disconnectApp } from "@/features/mcp/disconnect-action";
import { loadConnections } from "@/features/mcp/load-connections";
import { changeProgramAccess, connectProgram } from "./connect-action";
import { PROGRAM_CLIENT_ID } from "./consent";
import { greetingFor } from "./greeting";
import { loadDesktopAi, loadProgramSettings } from "./load-desktop-ai";

const USER = "11111111-1111-4111-8111-111111111111";
const revokeGrant = vi.fn();
let tables: Record<string, Record<string, unknown>[]>;
let before: Hook | undefined;
let db: never;
const open = () => tables.mcp_connections.filter((c) => !c.ended_at);
const connect = (o: object = {}) => connectProgram({ read: ["calendar", "sport"], change: ["calendar"], health: true, adult: true, ...o });

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("DESKTOP_AI_ENABLED", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  before = undefined;
  tables = {
    profiles: [{ user_id: USER, display_name: "Adam Nowak", modules: ["projekty"], health_consent: true, health_consent_at: null, adult_confirmed_at: null, timezone: "Europe/Warsaw", week_start: "mon", clock: "24", plan: "free" }],
    mcp_connections: [],
    assistant_conversations: [],
    mcp_usage: [],
  };
  let id = 0;
  const client = memorySupabase(tables, { before: (query) => before?.(query), defaults: () => ({ id: `${++id}2222222-2222-4222-8222-222222222222`, user_id: USER, ended_at: null, created_at: "2026-11-10T10:00:00Z" }) });
  db = Object.assign(client, { auth: { getUser: async () => ({ data: { user: { id: USER } } }), oauth: { revokeGrant } } }) as never;
  createClient.mockResolvedValue(db);
});

it("the database checks the same connection", () => {
  expect(readFileSync("supabase/migrations/20270128100000_desktop_ai.sql", "utf8")).toContain(`c.client_id = '${PROGRAM_CLIENT_ID}'`);
});

it("greets also a person without a name", () => {
  expect(greetingFor(null).text).toBe("Cześć. Co ostatnio najbardziej Cię męczy?");
});

it("connects, and a new consent ends the one before", async () => {
  expect((await connect()).ok).toBe(true);
  expect(tables.profiles[0].adult_confirmed_at).toBeTruthy();
  expect(open()).toMatchObject([{ client_id: PROGRAM_CLIENT_ID, client_name: "Program", read_modules: ["calendar", "sport"], change_modules: ["calendar"], consent_version: 2 }]);
  // The age was confirmed before
  expect((await connect({ read: ["calendar"], change: [], health: false, adult: false })).ok).toBe(true);
  expect(tables.mcp_connections).toHaveLength(2);
  expect(open()).toMatchObject([{ read_modules: ["calendar"], change_modules: [] }]);
});

it.each([
  ["no age", { adult: false }],
  ["health data without the consent", { health: false }],
  ["a module turned off on the account", { read: ["calendar", "food"] }],
  ["a change of what may not be read", { change: ["habits"] }],
  ["nothing to read", { read: [], change: [] }],
  ["not a list", { read: "calendar" }],
])("%s: nothing is saved", async (_, input) => {
  expect((await connect(input)).ok).toBe(false);
  expect(tables.mcp_connections).toEqual([]);
  expect(tables.profiles[0].adult_confirmed_at).toBeNull();
});

it("switched off: no connecting and nothing to show", async () => {
  vi.stubEnv("DESKTOP_AI_ENABLED", "");
  expect((await connect()).ok).toBe(false);
  expect(tables.mcp_connections).toEqual([]);
  expect(await loadDesktopAi(db, USER)).toBeNull();
});

it("tells the screen what is open now", async () => {
  expect(await loadDesktopAi(db, USER)).toMatchObject({ connected: false, isAdult: false, greeting: { text: "Cześć, Adam. Co ostatnio najbardziej Cię męczy?" }, read: [], change: [], conversations: [] });
  await connect();
  expect(await loadDesktopAi(db, USER)).toMatchObject({ connected: true, isAdult: true, read: ["calendar", "sport"], change: ["calendar"] });
  // Withdrawn on the account
  tables.profiles[0].health_consent = false;
  expect(await loadDesktopAi(db, USER)).toMatchObject({ connected: true, read: ["calendar"] });
});

describe("another choice of data", () => {
  const change = (o: object = {}) => changeProgramAccess({ read: ["calendar", "sport"], change: [], agreed: [], from: open()[0]?.id as string, ...o });

  it("ends the consent before and keeps it in the history, without asking again about the same health data", async () => {
    await connect();
    expect((await change({ read: ["calendar", "sport", "projects"], change: ["projects"] })).ok).toBe(true);
    expect(tables.mcp_connections).toHaveLength(2);
    expect(open()).toMatchObject([{ read_modules: ["calendar", "projects", "sport"], change_modules: ["projects"], consent_version: 2 }]);
  });

  it("what the person says about themselves needs its own tick, and another choice of modules keeps it", async () => {
    await connect({ about: true });
    expect(open()).toMatchObject([{ about_person: false }]);
    vi.stubEnv("ABOUT_PERSON_ENABLED", "1");
    await connect({ about: true });
    expect(open()).toMatchObject([{ about_person: true }]);
    await change({ read: ["calendar"] });
    expect(open()).toMatchObject([{ read_modules: ["calendar"], about_person: true }]);
    await change({ read: ["calendar"], about: false });
    expect(open()).toMatchObject([{ about_person: false }]);
    vi.stubEnv("ABOUT_PERSON_ENABLED", "");
    await change({ read: ["calendar"], about: true });
    expect(open()).toMatchObject([{ about_person: false }]);
  });

  it("new health data need the consent to that module", async () => {
    await connect({ read: ["calendar"], change: [], health: false });
    for (const agreed of [[], ["habits"]]) expect((await change({ agreed })).ok).toBe(false);
    expect(open()).toMatchObject([{ read_modules: ["calendar"] }]);
    expect((await change({ agreed: ["sport"] })).ok).toBe(true);
    expect(open()).toMatchObject([{ read_modules: ["calendar", "sport"] }]);
  });

  it("a screen from before another change does not open again what was withdrawn", async () => {
    await connect();
    const from = open()[0].id;
    await change({ read: ["calendar"] });
    expect((await change({ read: ["calendar", "sport", "projects"], agreed: ["sport"], from })).ok).toBe(false);
    expect(open()).toMatchObject([{ read_modules: ["calendar"] }]);
  });

  it("a later consent on the account does not open health data by itself", async () => {
    await connect({ read: ["calendar", "habits"], change: [] });
    Object.assign(tables.profiles[0], { health_consent_at: "2026-11-12T10:00:00Z" });
    const { access } = await loadProgramSettings(db, USER, { timezone: "Europe/Warsaw", today: "2026-11-17" });
    expect(access).toMatchObject({ read: ["calendar", "habits"], health: [] });
    expect((await change({ read: ["habits"] })).ok).toBe(false);
  });

  it.each([["nothing to read", { read: [] }], ["a module that is off", { read: ["food"], agreed: ["food"] }], ["not a list", { read: "calendar" }]])("%s: the access stays", async (_, input) => {
    await connect();
    expect((await change(input)).ok).toBe(false);
    expect(open()).toMatchObject([{ read_modules: ["calendar", "sport"] }]);
  });

  it("does not connect again after disconnecting, and does nothing while switched off", async () => {
    expect((await change({ read: ["calendar"] })).ok).toBe(false);
    await connect();
    vi.stubEnv("DESKTOP_AI_ENABLED", "");
    expect((await change({ read: ["calendar"] })).ok).toBe(false);
    expect(tables.mcp_connections).toHaveLength(1);
  });

  it("the date is of connecting, not of the last change of modules", async () => {
    const row = (created_at: string, ended_at: string | null) => ({ id: created_at, user_id: USER, client_id: PROGRAM_CLIENT_ID, client_name: "Program", read_modules: ["calendar"], change_modules: [], consent_version: 2, created_at, ended_at });
    tables.mcp_connections = [row("2026-10-01T10:00:00Z", "2026-10-05T10:00:00Z"), row("2026-11-02T10:00:00Z", "2026-11-09T10:00:00Z"), row("2026-11-09T10:00:01Z", null)];
    expect((await loadProgramSettings(db, USER, { timezone: "Europe/Warsaw", today: "2026-11-17" })).access?.since).toBe("02.11.2026");
  });
});

it("Settings show the program and disconnect it without the sign-in server", async () => {
  await connect();
  const { apps, used } = await loadConnections(db, USER, { timezone: "Europe/Warsaw", today: "2026-11-17" });
  expect(apps).toMatchObject([{ name: "Program", read: ["Kalendarz i Dziś", "Sport"] }]);
  expect(used).toBe(0);
  expect((await disconnectApp(apps[0].id)).ok).toBe(true);
  expect(open()).toEqual([]);
  expect(revokeGrant).not.toHaveBeenCalled();
});
