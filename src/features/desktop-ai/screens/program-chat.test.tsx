import { ReadableStream } from "node:stream/web";
import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { applyChange, router } = vi.hoisted(() => ({ applyChange: vi.fn(), router: { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() } }));
vi.mock("@/features/assistant/actions", () => ({ openConversation: vi.fn(async () => ({ ok: true })), stopAnswer: vi.fn(), deleteConversation: vi.fn() }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ applyChange, declineChange: vi.fn(), undoChange: vi.fn(), redoChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("@/features/notifications/inbox", () => ({ NotificationBell: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

import type { AiEnd, AiState } from "@/lib/desktop";
import { ProgramChat, type ProgramChatData } from "./program-chat";

const data: ProgramChatData = { connected: true, greeting: "Cześć, Adam. Co ostatnio najbardziej Cię męczy?", conversations: [], clock: { timezone: "Europe/Warsaw", today: "2026-11-17", weekStart: "mon", clock: "24" } };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const ask = vi.fn<(question?: unknown) => Promise<AiEnd>>();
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
    return json({ conversationId: "c1", title: "Rozmowa", userMessageId: "q1", messageId: `a${++answers}`, text: body.text ?? "Brak czasu", history: [] });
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

describe("files", () => {
  const draft = () => screen.queryByRole("list", { name: "Pliki do wysłania" });
  const field = () => screen.getByRole("textbox", { name: "Wiadomość" });
  const notes = new File(["kolokwium w środę"], "notatki.txt", { type: "text/plain" });
  const sound = new File([new Uint8Array([0, 1, 2])], "nagranie.m4a");
  const open = (files?: true) => {
    vi.stubGlobal("rhytmDesktop", { ai: { ask, signIn, files, stop: vi.fn(), onEvent: () => () => {} } });
    return render(<ProgramChat data={data}>{null}</ProgramChat>);
  };
  const input = (container: HTMLElement) => container.querySelector<HTMLInputElement>("input[type=file]")!;

  it("go with the question, while the server and the storage get only the name", async () => {
    const user = userEvent.setup();
    const { container } = open(true);
    await user.upload(input(container), [notes, sound]);
    expect(await screen.findByText("notatki.txt")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Tego pliku AI nie odczyta.");
    expect(field()).toHaveFocus();
    expect(screen.getByRole("button", { name: "Wyślij" })).toBeDisabled();
    await user.type(field(), "Kiedy?{Enter}");
    expect(await screen.findByText("Jasne.")).toBeInTheDocument();
    const text = 'Kiedy?\n\n[Dołączone pliki: "notatki.txt"]';
    expect(post).toHaveBeenCalledExactlyOnceWith({ kind: "new", ai: "claude", text, greeted: true });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ files: [{ name: "notatki.txt", type: "text/plain", data: "kolokwium w środę" }] }));
    expect(screen.getByRole("list", { name: "Dołączone pliki" })).toHaveTextContent("notatki.txt");
    expect(screen.getByText("Kiedy?")).toBeInTheDocument();
    expect(draft()).toBeNull();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("kolokwium");
    await user.type(field(), "A potem?{Enter}");
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(ask).toHaveBeenLastCalledWith(expect.not.objectContaining({ files: expect.anything() }));
  });

  it("come back with the text when the question is refused", async () => {
    const user = userEvent.setup();
    const { container } = open(true);
    await user.upload(input(container), notes);
    await screen.findByText("notatki.txt");
    vi.stubGlobal("fetch", async () => new Response('{"code":"failed"}', { status: 500 }));
    await user.type(field(), "Kiedy?{Enter}");
    await waitFor(() => expect(field()).toHaveValue("Kiedy?"));
    expect(draft()).toHaveTextContent("notatki.txt");
  });

  it("can be dropped, pasted and removed", async () => {
    const user = userEvent.setup();
    open(true);
    const dataTransfer = { types: ["Files"], files: [notes] };
    const area = screen.getByRole("region", { name: "Pierwsza rozmowa" });
    fireEvent.dragOver(area, { dataTransfer });
    expect(screen.getByText("Upuść pliki tutaj")).toBeInTheDocument();
    fireEvent.drop(area, { dataTransfer });
    expect(screen.queryByText("Upuść pliki tutaj")).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Usuń plik: notatki.txt" }));
    expect(draft()).toBeNull();
    expect(field()).toHaveFocus();
    // Cells copied from Excel
    fireEvent.paste(field(), { clipboardData: { types: ["text/plain", "Files"], files: [notes] } });
    fireEvent.paste(field(), { clipboardData: { types: ["Files"], files: [new File(["b"], "wklejony.txt")] } });
    expect(await screen.findByText("wklejony.txt")).toBeInTheDocument();
    expect(screen.queryByText("notatki.txt")).toBeNull();
  });

  it("dropped outside the conversation do nothing", () => {
    open(true);
    const drop = createEvent.drop(document.body, { dataTransfer: { types: ["Files"], files: [notes] } });
    fireEvent(document.body, drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(draft()).toBeNull();
  });

  it("an older program does not offer them", async () => {
    const { container } = open();
    expect(screen.queryByRole("button", { name: "Dodaj plik" })).toBeNull();
    expect(input(container)).toBeNull();
    const area = screen.getByRole("region", { name: "Pierwsza rozmowa" });
    fireEvent.dragOver(area, { dataTransfer: { types: ["Files"], files: [notes] } });
    fireEvent.drop(area, { dataTransfer: { types: ["Files"], files: [notes] } });
    expect(screen.queryByText("Upuść pliki tutaj")).toBeNull();
    expect(draft()).toBeNull();
  });
});

it("without a connection there is only the way to connect", () => {
  render(<ProgramChat data={{ ...data, connected: false }}>{null}</ProgramChat>);
  expect(screen.getByRole("link", { name: /Claude/ })).toHaveAttribute("href", "/asystent/polacz");
  expect(screen.queryByRole("textbox")).toBeNull();
});
