import { ReadableStream } from "node:stream/web";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() } }));
vi.mock("@/features/assistant/actions", () => ({ openConversation: vi.fn(async () => ({ ok: true })), stopAnswer: vi.fn() }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ applyChange: vi.fn(), declineChange: vi.fn(), undoChange: vi.fn(), redoChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/projekty", useRouter: () => router }));

import { AskProvider } from "@/features/assistant/ask/ask-provider";
import { AskSwitch } from "@/features/assistant/ask/ask-switch";
import type { AiEnd } from "@/lib/desktop";

const clock = { timezone: "Europe/Warsaw", today: "2026-11-17", weekStart: "mon", clock: "24" } as const;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ask = vi.fn<(question?: unknown) => Promise<AiEnd>>();
const post = vi.fn();
let refused: boolean;

beforeEach(() => {
  vi.resetAllMocks();
  refused = false;
  window.history.replaceState(null, "", "/projekty");
  ask.mockResolvedValue({ ok: true, text: "Zostały 3 dni." });
  vi.stubGlobal("rhytmDesktop", { ai: { ask, signIn: vi.fn(), stop: vi.fn(async () => {}), onEvent: () => () => {} } });
  vi.stubGlobal("ReadableStream", ReadableStream);
  let count = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return json({ title: "Rozmowa", sources: [], returns: [], memories: [], changes: [], messages: [] });
    const body = JSON.parse(init.body as string);
    if (url.endsWith("/odpowiedz")) return json({ message: { id: body.messageId, role: "assistant", status: body.status, text: body.text, sources: [], details: null, rating: null, createdAt: "2026-11-17T15:24:00Z" }, changes: [] });
    post(body);
    if (refused) return json({ code: "not-connected" }, 403);
    count++;
    return json({ conversationId: body.conversationId ?? `c${count}`, title: "Rozmowa", userMessageId: `q${count}`, messageId: `a${count}`, text: body.text, history: [] });
  });
});
afterEach(() => void vi.unstubAllGlobals());

const page = (connected = true) => (
  // Claude outside of the program is connected too, and is not asked
  <AskProvider claude={{ connected: true }} program={{ connected, clock }}>
    <main>
      <header data-ask-keep="">
        <AskSwitch />
      </header>
      <ul>
        <li data-ask="project" data-ask-ref="#1a2b3c4d" data-ask-label="Drony">Drony</li>
        <li data-ask="project" data-ask-label="Strona">Strona</li>
      </ul>
    </main>
  </AskProvider>
);
async function openBubble(label: string) {
  if (screen.getByRole("switch", { name: /Zapytaj AI/ }).getAttribute("aria-checked") === "false") act(() => void fireEvent.keyDown(document, { key: "j", ctrlKey: true }));
  act(() => void fireEvent.click(screen.getByText(label, { selector: "li" })));
  return within(await screen.findByRole("dialog", { name: `Pytanie o: ${label}` }));
}

it("answers at the place, and the conversation can be opened in Asystent", async () => {
  render(page());
  let bubble = await openBubble("Drony");
  await userEvent.click(bubble.getByRole("button", { name: "Zdążę w terminie?" }));
  expect(await bubble.findByText("Zostały 3 dni.")).toBeInTheDocument();
  expect(post).toHaveBeenCalledWith({ kind: "new", ai: "claude", text: "Zdążę w terminie?", about: { module: "projects", label: "Drony", ref: "#1a2b3c4d" } });
  expect(bubble.getByRole("link", { name: "Otwórz w Asystencie" })).toHaveAttribute("href", "/asystent/c1");

  // Another place starts another conversation, and the first one waits at its own
  bubble = await openBubble("Strona");
  expect(bubble.queryByText("Zostały 3 dni.")).toBeNull();
  await userEvent.type(bubble.getByRole("textbox"), "Co dalej?{Enter}");
  await waitFor(() => expect(bubble.getByRole("link", { name: "Otwórz w Asystencie" })).toHaveAttribute("href", "/asystent/c2"));
  bubble = await openBubble("Drony");
  expect(bubble.getByText("Zdążę w terminie?")).toBeInTheDocument();
});

it("an answer on its way can be stopped", async () => {
  const stop = vi.mocked((globalThis as unknown as { rhytmDesktop: { ai: { stop: () => Promise<void> } } }).rhytmDesktop.ai.stop);
  ask.mockReturnValue(new Promise((resolve) => stop.mockImplementation(async () => resolve({ ok: false, reason: "stopped", text: "Zostały" }))));
  render(page());
  const bubble = await openBubble("Drony");
  await userEvent.click(bubble.getByRole("button", { name: "Zdążę w terminie?" }));
  await waitFor(() => expect(ask).toHaveBeenCalled());
  await userEvent.click(bubble.getByRole("button", { name: "Zatrzymaj odpowiedź" }));
  expect(await bubble.findByText("Zostały…")).toBeInTheDocument();
});

it("closing the bubble ends the answer, and opening it in Asystent does not", async () => {
  const stop = vi.mocked((globalThis as unknown as { rhytmDesktop: { ai: { stop: () => Promise<void> } } }).rhytmDesktop.ai.stop);
  ask.mockReturnValue(new Promise((resolve) => stop.mockImplementation(async () => resolve({ ok: false, reason: "stopped", text: "" }))));
  const { unmount } = render(page());
  let bubble = await openBubble("Drony");
  await userEvent.click(bubble.getByRole("button", { name: "Zdążę w terminie?" }));
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  expect(stop).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(stop).toHaveBeenCalledTimes(1));

  let end = (_: AiEnd) => {};
  ask.mockReturnValue(new Promise((resolve) => (end = resolve)));
  bubble = await openBubble("Strona");
  await userEvent.type(bubble.getByRole("textbox"), "Co dalej?{Enter}");
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  const link = await bubble.findByRole("link", { name: "Otwórz w Asystencie" });
  link.addEventListener("click", (e) => e.preventDefault());
  await userEvent.click(link);
  unmount();
  expect(stop).toHaveBeenCalledTimes(1);
  await act(async () => end({ ok: true, text: "Gotowe." }));
});

it("text typed at another place stays when the first conversation gets its number", async () => {
  const fetched = globalThis.fetch;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && !url.endsWith("/odpowiedz")) await held;
    return fetched(url, init);
  });
  render(page());
  let bubble = await openBubble("Drony");
  await userEvent.click(bubble.getByRole("button", { name: "Zdążę w terminie?" }));
  bubble = await openBubble("Strona");
  await userEvent.type(bubble.getByRole("textbox"), "Co dalej?");
  await act(async () => release());
  await waitFor(() => expect(post).toHaveBeenCalled());
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(bubble.getByRole("textbox")).toHaveValue("Co dalej?");
});

it("without a connection leads to connecting, also when it has ended meanwhile", async () => {
  const { unmount } = render(page(false));
  let bubble = await openBubble("Drony");
  expect(bubble.getByRole("link", { name: "Połącz AI" })).toHaveAttribute("href", "/asystent/polacz");
  unmount();
  refused = true;
  render(page());
  bubble = await openBubble("Drony");
  await userEvent.click(bubble.getByRole("button", { name: "Zdążę w terminie?" }));
  expect(await screen.findByRole("link", { name: "Połącz AI" })).toBeInTheDocument();
  expect(ask).not.toHaveBeenCalled();
});
