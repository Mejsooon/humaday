import { ReadableStream } from "node:stream/web";
import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { forgetMemory, keepOffer, refuseOffer, applyChange, router } = vi.hoisted(() => ({ forgetMemory: vi.fn(), keepOffer: vi.fn(), refuseOffer: vi.fn(), applyChange: vi.fn(), router: { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() } }));
vi.mock("@/features/assistant/actions", () => ({ openConversation: vi.fn(async () => ({ ok: true })), stopAnswer: vi.fn(), deleteConversation: vi.fn(), forgetMemory }));
vi.mock("../offer-actions", () => ({ keepOffer, refuseOffer }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ applyChange, declineChange: vi.fn(), undoChange: vi.fn(), redoChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("@/features/notifications/inbox", () => ({ NotificationBell: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

import type { AiEnd, AiState } from "@/lib/desktop";
import { LoadedProgramConversation, ProgramChat, type ProgramChatData } from "./program-chat";

const data: ProgramChatData = { connected: true, greeting: { text: "Cześć, Adam. Co ostatnio najbardziej Cię męczy?", answers: ["Brak czasu"], isAboutPerson: false }, conversations: [], clock: { timezone: "Europe/Warsaw", today: "2026-11-17", weekStart: "mon", clock: "24" } };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const ask = vi.fn<(question?: unknown) => Promise<AiEnd>>();
const signIn = vi.fn<() => Promise<AiState>>();
const post = vi.fn();
let changes: unknown[];
let offer: string | undefined;
// What the server has saved as the question to ask again
let askedText: string;

beforeEach(() => {
  vi.resetAllMocks();
  changes = [];
  offer = undefined;
  askedText = "Brak czasu";
  window.history.replaceState(null, "", "/asystent");
  forgetMemory.mockResolvedValue({ ok: true });
  ask.mockResolvedValue({ ok: true, text: "Jasne." });
  vi.stubGlobal("rhytmDesktop", { ai: { ask, signIn, stop: vi.fn(), onEvent: () => () => {} } });
  // jsdom has none
  vi.stubGlobal("ReadableStream", ReadableStream);
  let answers = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return json([]);
    const body = JSON.parse(init.body as string);
    if (url.endsWith("/odpowiedz")) return json({ message: { id: body.messageId, role: "assistant", status: body.status, text: body.text, sources: [], details: null, rating: null, createdAt: "2026-11-17T15:24:00Z", offer }, changes });
    post(body);
    return json({ conversationId: "c1", title: "Rozmowa", userMessageId: "q1", messageId: `a${++answers}`, text: body.text ?? askedText, history: [] });
  });
});
afterEach(() => void vi.unstubAllGlobals());

it("the first conversation greets without asking, and a ready answer starts it", async () => {
  const user = userEvent.setup();
  render(<ProgramChat data={data}>{null}</ProgramChat>);
  expect(screen.getByText(data.greeting.text)).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Brak czasu" }));
  expect(post).toHaveBeenCalledWith({ kind: "new", ai: "claude", text: "Brak czasu", greeted: data.greeting.text });
  expect(await screen.findByText("Jasne.")).toBeInTheDocument();
  expect(screen.getByText(data.greeting.text)).toBeInTheDocument();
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
    expect(post).toHaveBeenCalledExactlyOnceWith({ kind: "new", ai: "claude", text, greeted: data.greeting.text });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ files: [{ name: "notatki.txt", type: "text/plain", data: "kolokwium w środę" }] }));
    expect(screen.getByRole("list", { name: "Dołączone pliki" })).toHaveTextContent("notatki.txt");
    expect(screen.getByText("Kiedy?")).toBeInTheDocument();
    expect(draft()).toBeNull();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("kolokwium");
    await user.type(field(), "A potem?{Enter}");
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(ask).toHaveBeenLastCalledWith(expect.not.objectContaining({ files: expect.anything() }));
  });

  it("are not asked about when they are gone", async () => {
    const conversation = { id: "c9", title: "Plan", sources: [], changes: [], returns: [], memories: [], messages: [{ id: "q", role: "user", text: 'Kiedy?\n\n[Dołączone pliki: "a.pdf"]' }, { id: "a", role: "assistant", text: "" }].map((m) => ({ ...m, status: m.role === "user" ? "done" : "error", sources: [], details: null, rating: null, createdAt: "2026-11-17T15:24:00Z" })) };
    window.history.replaceState(null, "", "/asystent/c9");
    vi.stubGlobal("rhytmDesktop", { ai: { ask, signIn, files: true, stop: vi.fn(), onEvent: () => () => {} } });
    render(
      <ProgramChat data={data}>
        <LoadedProgramConversation conversation={conversation as never} />
      </ProgramChat>,
    );
    expect(await screen.findByText("Plików już tu nie ma. Dodaj je ponownie w nowym pytaniu.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Spróbuj ponownie" })).toBeNull();
  });

  it("go again after a failure", async () => {
    const user = userEvent.setup();
    ask.mockResolvedValueOnce({ ok: false, reason: "failed", text: "" });
    const { container } = open(true);
    await user.upload(input(container), notes);
    await screen.findByText("notatki.txt");
    await user.type(field(), "Kiedy?{Enter}");
    vi.mocked(post).mockClear();
    const again = await screen.findByRole("button", { name: "Spróbuj ponownie" });
    askedText = 'Kiedy?\n\n[Dołączone pliki: "notatki.txt"]';
    await user.click(again);
    expect(await screen.findByText("Jasne.")).toBeInTheDocument();
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ files: [expect.objectContaining({ name: "notatki.txt" })] }));
  });

  it("are counted again when others came back while they were read", async () => {
    const user = userEvent.setup();
    const { container } = open(true);
    let finish!: (content: ArrayBuffer) => void;
    const slow = Object.assign(new File(["a"], "wolny.txt"), { arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => (finish = resolve)) });
    await user.upload(input(container), Array.from({ length: 10 }, (_, i) => new File(["a"], `${i}.txt`)));
    await screen.findByText("9.txt");
    let refuse!: (response: Response) => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (refuse = resolve)));
    await user.type(field(), "Kiedy?{Enter}");
    await user.upload(input(container), slow);
    expect(await screen.findByText("Czytam pliki…")).toBeInTheDocument();
    refuse(new Response('{"code":"failed"}', { status: 500 }));
    await screen.findByText("9.txt");
    finish(new TextEncoder().encode("b").buffer as ArrayBuffer);
    expect(await screen.findByText("Do jednego pytania dodasz najwyżej 10 plików.")).toBeInTheDocument();
    expect(screen.queryByText("Czytam pliki…")).toBeNull();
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

it("without internet keeps the question, and sends it once the check gets through", async () => {
  const user = userEvent.setup();
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  render(<ProgramChat data={data}>{null}</ProgramChat>);
  await user.type(screen.getByRole("textbox", { name: "Wiadomość" }), "Co jutro?{Enter}");
  expect(screen.getByText("Brak internetu.")).toBeInTheDocument();
  expect(post).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Wiadomość" })).toHaveValue("Co jutro?");

  await user.click(screen.getByRole("button", { name: "Sprawdź ponownie" }));
  await waitFor(() => expect(screen.queryByText("Brak internetu.")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Wyślij" }));
  expect(post).toHaveBeenCalledWith({ kind: "new", ai: "claude", text: "Co jutro?", greeted: data.greeting.text });
  onLine.mockRestore();
});

describe("a thing to remember", () => {
  const memory = { id: "a1", text: "We wtorki mam próby chóru", messageId: "a1", conversationId: "c1", conversationTitle: null, createdAt: "2026-11-17T15:25:00Z" };
  async function askWithOffer() {
    offer = memory.text;
    const user = userEvent.setup();
    render(<ProgramChat data={data}>{null}</ProgramChat>);
    await user.type(screen.getByRole("textbox", { name: "Wiadomość" }), "We wtorki mam próby chóru{Enter}");
    await screen.findByRole("group", { name: "Zapamiętać to na przyszłość?" });
    return user;
  }

  it("is saved only with the button, and can be taken back", async () => {
    const user = await askWithOffer();
    expect(keepOffer).not.toHaveBeenCalled();
    keepOffer.mockResolvedValue({ ok: true, memory });
    await user.click(screen.getByRole("button", { name: "Zapamiętaj" }));
    const undo = await screen.findByRole("button", { name: "Cofnij" });
    expect(keepOffer).toHaveBeenCalledWith("a1");
    expect(undo).toHaveFocus();
    await user.click(undo);
    expect(forgetMemory).toHaveBeenCalledWith("a1");
    expect(await screen.findByRole("button", { name: "Zapamiętaj" })).toHaveFocus();
  });

  it("goes away when refused, and comes back when that was not saved", async () => {
    const user = await askWithOffer();
    refuseOffer.mockResolvedValueOnce({ ok: false, message: "Nie udało się zapisać." });
    await user.click(screen.getByRole("button", { name: "Nie" }));
    await screen.findByRole("button", { name: "Nie" });
    refuseOffer.mockResolvedValue({ ok: true });
    await user.click(screen.getByRole("button", { name: "Nie" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Zapamiętać to na przyszłość?" })).toBeNull());
    expect(screen.getByRole("textbox", { name: "Wiadomość" })).toHaveFocus();
    expect(keepOffer).not.toHaveBeenCalled();
  });

  it("stays a question when it could not be saved", async () => {
    const user = await askWithOffer();
    keepOffer.mockResolvedValue({ ok: false, message: "Pamięć jest pełna." });
    await user.click(screen.getByRole("button", { name: "Zapamiętaj" }));
    expect(screen.getByRole("button", { name: "Zapamiętaj" })).toBeEnabled();
    expect(screen.queryByText("Zapamiętane")).toBeNull();
  });
});
