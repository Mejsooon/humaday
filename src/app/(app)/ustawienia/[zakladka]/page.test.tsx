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
vi.mock("@/features/plan/load-plan", () => ({ loadPlan: async () => "free", loadUsage: vi.fn(), loadAssistantEnabled: async () => true }));
vi.mock("@/features/mcp/config", () => ({ MCP_PATH: "/api/mcp", mcpOriginFor: async () => null }));
vi.mock("@/features/assistant/load-chat", () => ({ loadEnabledAccess }));

import SettingsTabPage from "./page";

// The server components inside the page, by name
function inside(node: ReactNode, name: string): ReactElement<object> | undefined {
  if (Array.isArray(node)) return node.map((child) => inside(child, name)).find(Boolean);
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  return typeof node.type === "function" && node.type.name === name ? node : inside(node.props.children, name);
}
async function run(name: string) {
  const page = await SettingsTabPage({ params: Promise.resolve({ zakladka: "asystent" }), searchParams: Promise.resolve({}) });
  const element = inside(page, name)!;
  return (element.type as (props: object) => Promise<ReactElement<{ assistant: boolean }>>)(element.props);
}

beforeEach(() => {
  vi.unstubAllEnvs();
  loadEnabledAccess.mockReset().mockResolvedValue(null);
});

it("an account with the assistant has no tab of it and no page when the assistant is off", async () => {
  vi.stubEnv("ASSISTANT_IN_APP", "");
  expect((await run("TabsWithPlan")).props.assistant).toBe(false);
  await expect(run("Assistant")).rejects.toThrow("NEXT_NOT_FOUND");
  expect(loadEnabledAccess).not.toHaveBeenCalled();
});

it("the switch brings the tab back", async () => {
  vi.stubEnv("ASSISTANT_IN_APP", "1");
  expect((await run("TabsWithPlan")).props.assistant).toBe(true);
});
