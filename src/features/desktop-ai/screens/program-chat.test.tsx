import { ReadableStream } from "node:stream/web";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { applyChange, router } = vi.hoisted(() => ({ applyChange: vi.fn(), router: { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() } }));
vi.mock("@/features/assistant/actions", () => ({ openConversation: vi.fn(async () => ({ ok: true })), stopAnswer: vi.fn(), deleteConversation: vi.fn() }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ applyChange, declineChange: vi.fn(), undoChange: vi.fn(), redoChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("@/features/notifications/inbox", () => ({ NotificationBell: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

import type { AiEnd, AiState } from "@/lib/desktop";
import { ProgramChat, type ProgramChatData } from "./program-chat";

const data: ProgramChatData = { connected: true, greeting: "Cześć, Adam. Co ostatnio najbardziej Cię męczy?", conversations: [], clock: { timezone: "Europe/Warsaw", today: "2026-11-17", weekStart: "mon", clock: "24" } };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const ask = vi.fn<() => Promise<AiEnd>>();
const signIn = vi.fn<() => Promise<AiState>>();
const post = vi.fn();
let changes: unknown[];

beforeEach(() => {
  vi.resetAllMocks();
  changes = [];
  window.history.replaceState(null, "", "/asystent");
  ask.mockResolvedValue({ ok: true, text: "Jasne." });
  vi.stubGlobal("rhytmDesktop", { ai: { ask, signIn, stop: vi.fn(), onEvent: () => () => {} } });
  // jsdom has none
  vi.stubGlobal("ReadableStream", ReadableStream);
  let answers = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return json([]);
    const body = JSON.parse(init.body as string);
    if (url.endsWith("/odpowiedz")) return json({ message: { id: body.messageId, role: "assistant", status: body.status, text: body.text, sources: [], details: null, rating: null, createdAt: "2026-11-17T15:24:00Z" }, changes });
    post(body);
    return json({ conversationId: "c1", title: "Rozmowa", userMessageId: "q1", messageId: `a${++answers}`, text: "Brak czasu", history: [] });
  });
});
afterEach(() => void vi.unstubAllGlobals());

it("the first conversation greets without asking, and a ready answer starts it", async () => {
  const user = userEvent.setup();
  render(<ProgramChat data={data}>{null}</ProgramChat>);
  expect(screen.getByText(data.greeting)).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Brak czasu" }));
  expect(post).toHaveBeenCalledWith({ kind: "new", ai: "claude", text: "Brak czasu", greeted: true });
  expect(await screen.findByText("Jasne.")).toBeInTheDocument();
  expect(screen.getByText(data.greeting)).toBeInTheDocument();
});

it("logged out signs in and asks the same question again", async () => {
  const user = userEvent.setup();
  ask.mockResolvedValueOnce({ ok: false, reason: "signed-out", text: "" });
  signIn.mockResolvedValue("ready");
  render(<ProgramChat data={data}>{null}</ProgramChat>);
  await user.click(screen.getByRole("button", { name: "Brak czasu" }));
  await user.click(await screen.findByRole("button", { name: "Zaloguj ponownie" }));
  expect(await screen.findByText("Jasne.")).toBeInTheDocument();
  expect(signIn).toHaveBeenCalledWith("claude");
  expect(post).toHaveBeenLastCalledWith({ kind: "again", conversationId: "c1" });
});

it("deletes only after the button on the card", async () => {
  const user = userEvent.setup();
  const change = { id: "k1", kind: "request", state: "open", card: { type: "change", modules: ["calendar"], title: "Blok przeniesiony do Kosza", openTitle: "Usunąć blok?", rows: [["Fryzjer", "pt. 15:30", "w Koszu"]], link: { href: "/kalendarz", label: "Pokaż w Kalendarzu" } }, text: "", note: null, chosen: null, messageId: "a1", createdAt: "2026-11-17T15:24:00Z", appliedAt: null, canUndo: false, isExpired: false };
  changes = [change];
  applyChange.mockResolvedValue({ ok: true, change: { ...change, state: "applied", appliedAt: "2026-11-17T15:25:00Z", canUndo: true } });
  render(<ProgramChat data={data}>{null}</ProgramChat>);
  await user.type(screen.getByRole("textbox", { name: "Wiadomość" }), "Usuń fryzjera{Enter}");
  const remove = await screen.findByRole("button", { name: "Przenieś do Kosza" });
  expect(applyChange).not.toHaveBeenCalled();
  await user.click(remove);
  await waitFor(() => expect(applyChange).toHaveBeenCalled());
  expect(await screen.findByRole("button", { name: "Cofnij" })).toBeInTheDocument();
});

it("without a connection there is only the way to connect", () => {
  render(<ProgramChat data={{ ...data, connected: false }}>{null}</ProgramChat>);
  expect(screen.getByRole("link", { name: /Claude/ })).toHaveAttribute("href", "/asystent/polacz");
  expect(screen.queryByRole("textbox")).toBeNull();
});
