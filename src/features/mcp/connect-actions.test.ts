import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "abcdefgh12345678";
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const state = vi.hoisted(() => ({ on: true, supabase: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("./config", () => ({ mcpOrigin: async () => (state.on ? "https://humaday.app" : null) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.supabase }));

import { approveConnection, denyConnection } from "./connect-actions";
import { appAt, isRequestId } from "./connect-path";
import { readConnectRequest } from "./connect-request";

// Keeps the order of everything that is sent
function fake({ redirect = CLAUDE, details, approve, profile = {}, grants = [] as string[], open = [] as string[], insertError = null as object | null } = {} as {
  redirect?: string; details?: object; approve?: object; profile?: object; grants?: string[]; open?: string[]; insertError?: object | null;
}) {
  const sent: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
      oauth: {
        getAuthorizationDetails: async () => details ?? { data: { authorization_id: ID, redirect_uri: redirect, client: { id: "c1", name: "Claude" }, user: { id: "u1", email: "a@b.pl" }, scope: "" }, error: null },
        approveAuthorization: async () => (sent.push("approve"), approve ?? { data: { redirect_url: `${CLAUDE}?code=1&state=2` }, error: null }),
        denyAuthorization: async () => (sent.push("deny"), { data: { redirect_url: `${CLAUDE}?error=access_denied` }, error: null }),
        listGrants: async () => ({ data: grants.map((id) => ({ client: { id } })), error: null }),
        revokeGrant: async ({ clientId }: { clientId: string }) => (sent.push(`revoke ${clientId}`), { data: {}, error: null }),
      },
    },
    from: (table: string) =>
      table === "profiles"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { modules: ["projekty", "odzywianie"], health_consent: true, plan: "free", ...profile }, error: null }) }) }) }
        : {
            select: () => ({ is: () => ({ gte: async () => ({ data: open.map((client_id) => ({ client_id })), error: null }) }) }),
            insert: (row: Record<string, unknown>) => ({ select: () => ({ single: async () => (sent.push("insert"), saved.push(row), { data: insertError ? null : { id: "new" }, error: insertError }) }) }),
            update: () => ({
              eq: (column: string, value: string) => ({
                is: () => {
                  sent.push(`end ${column} ${value}`);
                  return { select: async () => ({ data: open.map((client_id) => ({ client_id })), error: null }) };
                },
              }),
            }),
          },
  };
  state.supabase = supabase;
  return { sent, saved, supabase: supabase as never };
}

beforeEach(() => {
  state.on = true;
  vi.stubEnv("MCP_ENABLED", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("with MCP on only for chosen accounts another person cannot connect", async () => {
  vi.stubEnv("MCP_ENABLED", "11111111-1111-4111-8111-111111111111");
  const { sent, supabase } = fake();
  expect(await readConnectRequest(supabase, ID)).toEqual({ kind: "expired" });
  expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(false);
  expect((await denyConnection(ID)).ok).toBe(false);
  expect(sent).toEqual([]);
});

it.each([
  [500, null],
  [429, null],
  [401, { kind: "expired" }],
])("the account cannot be checked (%s)", async (status, expected) => {
  const { supabase } = fake();
  Object.assign((supabase as { auth: object }).auth, { getUser: async () => ({ data: { user: null }, error: { status } }) });
  if (expected) expect(await readConnectRequest(supabase, ID)).toEqual(expected);
  else await expect(readConnectRequest(supabase, ID)).rejects.toThrow(String(status));
});

describe("where an app may go back", () => {
  it.each([
    [CLAUDE, "Claude"],
    ["https://chatgpt.com/connector/oauth/AbC_12-x", "ChatGPT"],
    ["https://claude.ai/api/mcp/auth_callback/x", undefined],
    ["https://claude.ai/other", undefined],
    ["http://claude.ai/api/mcp/auth_callback", undefined],
    ["https://claude.ai.evil.example/api/mcp/auth_callback", undefined],
    ["https://claude.ai:8443/api/mcp/auth_callback", undefined],
    ["https://x@claude.ai/api/mcp/auth_callback", undefined],
    ["https://chatgpt.com/connector/oauth/../../evil", undefined],
    ["https://chatgpt.com/connector/oauth/", undefined],
    ["http://localhost:3000/callback", undefined],
    ["javascript:alert(1)", undefined],
    ["", undefined],
  ])("%s → %s", (address, name) => expect(appAt(address)?.name).toBe(name));

  it("an id cannot change the address of Supabase", () => {
    expect(isRequestId(ID)).toBe(true);
    for (const id of ["../../user1", "abcdefgh/consent", "abcdefgh?x=1", "short", undefined, [ID]]) expect(isRequestId(id)).toBe(false);
  });
});

describe("approving", () => {
  it("saves the consent before the app is let in, and ends the one before", async () => {
    const { sent, saved } = fake();
    expect(await approveConnection({ id: ID, read: ["food", "calendar"], change: ["calendar"], health: true })).toEqual({ ok: true, address: `${CLAUDE}?code=1&state=2` });
    expect(sent).toEqual(["end client_name Claude", "insert", "approve"]);
    expect(saved).toEqual([{ client_id: "c1", client_name: "Claude", read_modules: ["calendar", "food"], change_modules: ["calendar"], consent_version: 4, about_person: false }]);
  });

  it("gives what the person says about themselves only when it was asked about and ticked", async () => {
    const give = async (about: unknown) => {
      const { saved } = fake();
      await approveConnection({ id: ID, read: ["calendar"], change: [], health: false, about: about as boolean });
      return saved[0].about_person;
    };
    expect(await give(true)).toBe(false);
    vi.stubEnv("ABOUT_PERSON_ENABLED", "1");
    expect([await give(true), await give(false), await give("yes")]).toEqual([true, false, false]);
    vi.stubEnv("ABOUT_PERSON_ENABLED", "");
  });

  it("Claude added again under a new client takes the place of the old one", async () => {
    const { sent } = fake({ open: ["old", "c1"] });
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(true);
    expect(sent).toEqual(["end client_name Claude", "insert", "approve", "revoke old"]);
  });

  it("an app outside the list gets nothing, whatever its name", async () => {
    const { sent } = fake({ redirect: "https://claude-login.example/cb" });
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(false);
    expect((await denyConnection(ID)).ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it.each([
    ["nothing chosen", { read: [], change: [] }, {}],
    ["a module that is off on the account", { read: ["money"], change: [] }, {}],
    ["a change without reading", { read: ["calendar"], change: ["projects"] }, {}],
    ["health data without the consent", { read: ["calendar", "sport"], change: [] }, { health_consent: false }],
    ["health data without the agreement on the screen", { read: ["calendar", "sport"], change: [], health: false }, {}],
    ["an unknown module", { read: ["passwords"], change: [] }, {}],
    ["not a list", { read: "calendar", change: [] }, {}],
  ])("%s: nothing is saved", async (_, chosen, profile) => {
    const { sent } = fake({ profile });
    expect((await approveConnection({ id: ID, health: true, ...chosen } as never)).ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it("without health data no agreement is needed", async () => {
    const { saved } = fake();
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: false })).ok).toBe(true);
    expect(saved).toHaveLength(1);
  });

  it("when Supabase refuses, the consent just saved ends", async () => {
    const { sent } = fake({ approve: { data: null, error: { status: 400 } } });
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(false);
    expect(sent).toEqual(["end client_name Claude", "insert", "approve", "end id new"]);
  });

  it("when the consent cannot be saved, the app is not let in", async () => {
    const { sent } = fake({ insertError: { code: "x" } });
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(false);
    expect(sent).toEqual(["end client_name Claude", "insert"]);
  });

  it("does nothing while MCP is off", async () => {
    state.on = false;
    const { sent } = fake();
    expect((await approveConnection({ id: ID, read: ["calendar"], change: [], health: true })).ok).toBe(false);
    expect((await denyConnection(ID)).ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it("a refusal goes back to the app and saves nothing", async () => {
    const { sent } = fake();
    expect(await denyConnection(ID)).toEqual({ ok: true, address: `${CLAUDE}?error=access_denied` });
    expect(sent).toEqual(["deny"]);
  });
});

describe("a request Supabase has already approved", () => {
  const details = { data: { redirect_url: `${CLAUDE}?code=1` }, error: null };

  it("is connected when the connection is open, and the person clicks to go back", async () => {
    const { supabase, sent } = fake({ details, grants: ["c1"], open: ["c1"] });
    expect(await readConnectRequest(supabase, ID)).toMatchObject({ kind: "connected", app: { name: "Claude" }, address: `${CLAUDE}?code=1` });
    expect(sent).toEqual([]);
  });

  it("without an open connection the approval is taken back, so the next attempt asks again", async () => {
    const { supabase, sent } = fake({ details, grants: ["c1", "c2"], open: ["c2"] });
    expect(await readConnectRequest(supabase, ID)).toEqual({ kind: "expired" });
    expect(sent).toEqual(["revoke c1"]);
  });

  it("never sends the browser outside the list", async () => {
    const { supabase } = fake({ details: { data: { redirect_url: "https://evil.example/?code=1" }, error: null }, grants: ["c1"], open: ["c1"] });
    expect(await readConnectRequest(supabase, ID)).toEqual({ kind: "expired" });
  });
});

it("an old request is expired, an outage is an error", async () => {
  expect(await readConnectRequest(fake({ details: { data: null, error: { status: 404 } } }).supabase, ID)).toEqual({ kind: "expired" });
  await expect(readConnectRequest(fake({ details: { data: null, error: { status: 503 } } }).supabase, ID)).rejects.toThrow();
});
