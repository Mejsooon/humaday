import { ReadableStream } from "node:stream/web";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { router, deleteConversation } = vi.hoisted(() => ({ router: { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }, deleteConversation: vi.fn() }));
vi.mock("@/features/assistant/actions", () => ({ openConversation: async () => ({ ok: true }), stopAnswer: vi.fn(), deleteConversation }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ applyChange: vi.fn(), declineChange: vi.fn(), undoChange: vi.fn(), redoChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("@/features/notifications/inbox", () => ({ NotificationBell: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

import type { AiEnd } from "@/lib/desktop";
import { ProgramChat, type ProgramChatData } from "./program-chat";

// A small server: the conversations as they are stored
type Stored = { id: string; role: string; status: string; text: string };
let stored: Record<string, Stored[]>;
let changes: unknown[];
let count = 0;
let refusal: Promise<string> | null;
const finishers: ((end: AiEnd) => void)[] = [];
const ask = vi.fn();
const stop = vi.fn();

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const view = (m: Stored) => ({ ...m, sources: [], details: null, rating: null, createdAt: "2026-11-17T15:24:00Z" });
const entry = (id: string) => ({ id, title: `Rozmowa ${id}`, sources: [], lastMessageAt: "2026-11-17T15:24:00Z", preview: "", isNew: false });
const data = (): ProgramChatData => ({ connected: true, greeting: { text: "Cześć.", answers: [], isAboutPerson: false }, conversations: Object.keys(stored).map(entry), clock: { timezone: "Europe/Warsaw", today: "2026-11-17", weekStart: "mon", clock: "24" } });

beforeEach(() => {
  vi.clearAllMocks();
  stored = {};
  changes = [];
  refusal = null;
  finishers.length = 0;
  deleteConversation.mockResolvedValue({ ok: true });
  ask.mockImplementation(() => new Promise<AiEnd>((resolve) => finishers.push(resolve)));
  stop.mockImplementation(async () => finishers.at(-1)?.({ ok: false, reason: "stopped", text: "Zaczynam od" }));
  vi.stubGlobal("rhytmDesktop", { ai: { ask, stop, signIn: vi.fn(), onEvent: () => () => {} } });
  // jsdom has none
  vi.stubGlobal("ReadableStream", ReadableStream);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const id = url.split("/").at(-1)!;
    if (init?.method !== "POST") return stored[id] ? json({ title: `Rozmowa ${id}`, sources: [], changes, returns: [], memories: [], messages: stored[id].map(view) }) : json({}, 404);
    const body = JSON.parse(init.body as string);
    if (id === "odpowiedz") {
      const message = Object.values(stored).flat().find((m) => m.id === body.messageId);
      if (!message) return json({ code: "missing" }, 404);
      Object.assign(message, { status: body.status, text: body.text });
      return json({ message: view(message), changes });
    }
    if (refusal) return json({ code: await refusal }, 403);
    const n = ++count;
    const conversationId = body.conversationId ?? `c${n}`;
    (stored[conversationId] ??= []).push({ id: `q${n}`, role: "user", status: "done", text: body.text }, { id: `a${n}`, role: "assistant", status: "pending", text: "" });
    return json({ conversationId, title: body.text, userMessageId: `q${n}`, messageId: `a${n}`, text: body.text, history: [] });
  });
});
afterEach(() => void vi.unstubAllGlobals());

const show = (path: string) => {
  window.history.replaceState(null, "", path);
  return render(<ProgramChat data={data()}>{null}</ProgramChat>);
};
const write = (text: string) => userEvent.type(screen.getByRole("textbox", { name: "Wiadomość" }), `${text}{Enter}`);
const stopButton = () => screen.findByRole("button", { name: /Zatrzymaj/ });

// Asks and leaves for so long that Next unmounts the screen; the answer goes on. Returns the id of the conversation.
async function askAndLeave() {
  const { unmount } = show("/asystent");
  await write("Co jutro?");
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  unmount();
  return Object.keys(stored)[0];
}

it("an answer that goes on is not broken off, and its end comes with the card", async () => {
  const id = await askAndLeave();
  show(`/asystent/${id}`);
  await stopButton();
  expect(screen.queryByText(/nie dokończył/)).toBeNull();
  changes = [{ id: "k1", kind: "request", state: "applied", card: { type: "change", modules: ["calendar"], title: "Bieg przesunięty", openTitle: "Przesunąć bieg?", rows: [["Bieg", "7:00", "7:30"]], link: { href: "/kalendarz", label: "Pokaż w Kalendarzu" } }, text: "", note: null, chosen: null, messageId: stored[id][1].id, createdAt: "2026-11-17T15:24:00Z", appliedAt: "2026-11-17T15:24:00Z", canUndo: true, isExpired: false }];
  await act(async () => finishers[0]({ ok: true, text: "Jutro biegasz." }));
  expect(await screen.findByText("Jutro biegasz.", {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByText("Bieg przesunięty")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Zatrzymaj/ })).toBeNull();
}, 10_000);

it("the stop button of the next screen stops it and shows the text until then", async () => {
  const id = await askAndLeave();
  show(`/asystent/${id}`);
  await userEvent.click(await stopButton());
  expect(await screen.findByText("Zaczynam od…")).toBeInTheDocument();
  expect(stored[id][1].status).toBe("stopped");
});

it("a pending answer of another run of the program is broken off at once", async () => {
  stored = { old: [{ id: "q0", role: "user", status: "done", text: "Co jutro?" }, { id: "a0", role: "assistant", status: "pending", text: "" }] };
  show("/asystent/old");
  expect(await screen.findByText(/nie dokończył/)).toBeInTheDocument();
});

it("a question in another conversation first ends the one that goes on", async () => {
  const id = await askAndLeave();
  show("/asystent");
  await write("A w sobotę?");
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(stored[id][1]).toMatchObject({ status: "stopped", text: "Zaczynam od…" });
  await act(async () => finishers[1]({ ok: true, text: "W sobotę nic." }));
  expect(await screen.findByText("W sobotę nic.")).toBeInTheDocument();
});

it("deleting its conversation stops it", async () => {
  const id = await askAndLeave();
  show(`/asystent/${id}`);
  await stopButton();
  await userEvent.click(screen.getByRole("button", { name: "Rozmowy" }));
  await userEvent.click(await screen.findByRole("button", { name: /^Usuń rozmowę: / }));
  await userEvent.click(await screen.findByRole("button", { name: "Usuń rozmowę" }));
  await waitFor(() => expect(deleteConversation).toHaveBeenCalledWith(id));
  expect(stop).toHaveBeenCalled();
});

it.each([["/asystent", 1], ["/kalendarz", 0]])("a refusal that comes on %s opens connecting %i times", async (path, times) => {
  let refuse!: (code: string) => void;
  refusal = new Promise((resolve) => (refuse = resolve));
  show("/asystent");
  await write("Co jutro?");
  window.history.replaceState(null, "", path);
  await act(async () => {
    refuse("not-connected");
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(router.push).toHaveBeenCalledTimes(times);
});
