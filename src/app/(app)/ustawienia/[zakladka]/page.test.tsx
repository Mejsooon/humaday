import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const loadEnabledAccess = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/features/plan/load-plan", () => ({ loadPlan: async () => "free", loadAssistantEnabled: async () => true }));
vi.mock("@/features/mcp/config", () => ({ MCP_PATH: "/api/mcp", mcpOriginFor: async () => null }));
vi.mock("@/features/settings/load-about", () => ({ loadAbout: async () => ({ tone: "friend", memory: null, clock: {} }) }));
vi.mock("@/features/assistant/load-chat", () => ({ loadEnabledAccess }));

import { AssistantAbout } from "@/features/settings/assistant-about";
import SettingsTabPage from "./page";

// The server components inside the page, by name
function inside(node: ReactNode, name: string): ReactElement<object> | undefined {
  if (Array.isArray(node)) return node.map((child) => inside(child, name)).find(Boolean);
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  return typeof node.type === "function" && node.type.name === name ? node : inside(node.props.children, name);
}
async function run() {
  const page = await SettingsTabPage({ params: Promise.resolve({ zakladka: "asystent" }), searchParams: Promise.resolve({}) });
  const element = inside(page, "Assistant")!;
  return (element.type as (props: object) => Promise<ReactElement>)(element.props);
}

beforeEach(() => {
  vi.unstubAllEnvs();
  loadEnabledAccess.mockReset().mockResolvedValue(null);
});

it("without the old assistant the tab shows the tone, and its settings are not read", async () => {
  vi.stubEnv("ASSISTANT_IN_APP", "");
  expect((await run()).type).toBe(AssistantAbout);
  expect(loadEnabledAccess).not.toHaveBeenCalled();
});

it("an account outside the old assistant gets the tone too", async () => {
  vi.stubEnv("ASSISTANT_IN_APP", "1");
  expect((await run()).type).toBe(AssistantAbout);
  expect(loadEnabledAccess).toHaveBeenCalled();
});
