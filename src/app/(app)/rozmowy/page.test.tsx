import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadChat, openConversationOf } = vi.hoisted(() => ({ loadChat: vi.fn(), openConversationOf: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/server", () => ({ after: vi.fn(), connection: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/features/assistant/load-chat", () => ({ loadChat }));
vi.mock("@/features/assistant/nudges/start-nudge", () => ({ openConversationOf }));
vi.mock("@/features/assistant/chat-screen", () => ({ ChatScreen: () => null, LoadedConversation: () => null }));

import ConversationPage from "./[id]/page";
import ChatLayout from "./layout";

// Both wrap their data in Suspense; call the inner server component directly
function renderInner(element: ReactElement) {
  const inner = (element as ReactElement<{ children: ReactElement<object> }>).props.children;
  return (inner.type as (props: object) => Promise<unknown>)(inner.props);
}
const page = () => renderInner(ConversationPage({ params: Promise.resolve({ id: "c1" }) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ASSISTANT_IN_APP", "1");
});

describe("/rozmowy", () => {
  it("with the assistant off an older notification leads to the plan, and no conversation is started", async () => {
    vi.stubEnv("ASSISTANT_IN_APP", "");
    await expect(page()).rejects.toThrow("REDIRECT:/dzis");
    await expect(renderInner(ChatLayout({ children: null }))).rejects.toThrow("REDIRECT:/dzis");
    expect(openConversationOf).not.toHaveBeenCalled();
  });

  it("an account without the assistant → notFound()", async () => {
    loadChat.mockResolvedValue(null);
    await expect(renderInner(ChatLayout({ children: null }))).rejects.toThrow("NEXT_NOT_FOUND");
    loadChat.mockResolvedValue({});
    await expect(renderInner(ChatLayout({ children: null }))).resolves.toBeTruthy();
  });

  it("an unknown or foreign conversation → notFound()", async () => {
    openConversationOf.mockResolvedValue(null);
    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(openConversationOf).toHaveBeenCalledWith(expect.anything(), "u1", "c1", expect.any(Function));
    openConversationOf.mockResolvedValue({ id: "c1" });
    await expect(page()).resolves.toBeTruthy();
  });
});
