import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/assistant/actions", () => ({}));

import type { ChatEvent } from "@/features/assistant/chat-core";
import type { AiBridge, AiEnd, AiEvent } from "@/lib/desktop";
import { programHost, settled } from "./program-host";
import { CLAUDE } from "./screens/ai-info";

const opened = { conversationId: "c1", title: "Plan", userMessageId: "q1", messageId: "a1", text: "Co jutro?", history: [{ role: "user", text: "Hej" }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let emit: (event: AiEvent) => void;
let finish: (end: AiEnd) => void;
const ask = vi.fn();
const stop = vi.fn();
const openConnect = vi.fn();
const saveAnswer = vi.fn();
const openQuestion = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  ask.mockImplementation(() => new Promise<AiEnd>((resolve) => (finish = resolve)));
  stop.mockResolvedValue(undefined);
  openQuestion.mockImplementation(async () => json(opened));
  saveAnswer.mockImplementation(async (body) => json({ message: { id: "a1", role: "assistant", ...body }, changes: [] }));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => (url.endsWith("/odpowiedz") ? saveAnswer : openQuestion)(JSON.parse(init.body as string)));
});

function host() {
  const bridge = { ask, stop, onEvent: (listener: typeof emit) => ((emit = listener), () => {}) } as unknown as AiBridge;
  return programHost({ bridge, ai: CLAUDE, openConnect, refresh: vi.fn(), address: { read: () => "/asystent", push: vi.fn(), replace: vi.fn() } as never, showError: vi.fn(), showNote: vi.fn() });
}
const eventsOf = async (response: Awaited<ReturnType<ReturnType<typeof host>["ask"]>>) => (await new Response(response.body).text()).trim().split("\n").map((line) => JSON.parse(line) as ChatEvent);
const asked = () => vi.waitFor(() => expect(ask).toHaveBeenCalled());

describe("the files of a question", () => {
  const files = [{ name: "a.txt", type: "text/plain", data: "tajna treść" }];
  const text = 'Co tu jest?\n\n[Dołączone pliki: "a.txt"]';
  const end = async (program: ReturnType<typeof host>, question: object, result: AiEnd) => {
    const response = await program.ask(question);
    await vi.waitFor(() => expect(ask).toHaveBeenCalled());
    const [given] = ask.mock.calls[0];
    finish(result);
    await eventsOf(response);
    ask.mockClear();
    return given;
  };
  const failed: AiEnd = { ok: false, reason: "failed", text: "" };
  beforeEach(() => openQuestion.mockImplementation(async () => json({ ...opened, text })));

  it("go only to the program, again after a failure, and never after an answer", async () => {
    const program = host();
    expect(await end(program, { kind: "new", text, files }, failed)).toMatchObject({ text, files });
    expect(await end(program, { kind: "again", conversationId: "c1" }, { ok: true, text: "Plan." })).toMatchObject({ text, files });
    // Answered, so they are gone, and without them it is not asked
    await eventsOf(await program.ask({ kind: "again", conversationId: "c1" }));
    expect(ask).not.toHaveBeenCalled();
    expect(saveAnswer).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error", text: "" }));
    expect(openQuestion.mock.calls.map(([body]) => body)).toEqual([{ kind: "new", ai: "claude", text }, { kind: "again", conversationId: "c1" }, { kind: "again", conversationId: "c1" }]);
    expect(JSON.stringify([openQuestion.mock.calls, saveAnswer.mock.calls])).not.toContain("tajna");
  });

  it("do not go with another question", async () => {
    const program = host();
    await end(program, { kind: "new", text, files }, failed);
    openQuestion.mockImplementation(async () => json({ ...opened, text: "Inne z drugiego okna" }));
    expect(await end(program, { kind: "again", conversationId: "c1" }, failed)).not.toHaveProperty("files");
    await end(program, { kind: "new", text, files }, failed);
    expect(await end(program, { kind: "new", text: "Dalej" }, failed)).not.toHaveProperty("files");
  });
});

describe("a question to the program", () => {
  it("goes to the program with its history, and the saved answer comes back with its changes", async () => {
    saveAnswer.mockResolvedValue(json({ message: { id: "a1", text: "Bieg o 7." }, changes: [{ id: "k1" }] }));
    const response = await host().ask({ kind: "new", text: "Co jutro?", greeted: "Cześć." });
    expect(openQuestion).toHaveBeenCalledWith({ kind: "new", ai: "claude", text: "Co jutro?", greeted: "Cześć." });
    await asked();
    expect(ask).toHaveBeenCalledWith({ ai: "claude", messageId: "a1", text: "Co jutro?", history: opened.history });
    emit({ messageId: "a1", t: "step", tool: "read", module: "calendar" });
    emit({ messageId: "a1", t: "step", tool: "read", module: "projects" });
    emit({ messageId: "older", t: "delta", text: "Nie tutaj" });
    emit({ messageId: "a1", t: "delta", text: "Bieg" });
    finish({ ok: true, text: "Bieg o 7." });
    const events = await eventsOf(response);
    expect(events.map((e) => e.t)).toEqual(["start", "step", "step", "delta", "ended"]);
    expect(events[2]).toMatchObject({ id: "step-1", text: "Czytam Kalendarz i Projekty" });
    expect(saveAnswer).toHaveBeenCalledExactlyOnceWith({ messageId: "a1", text: "Bieg o 7.", status: "done" });
    expect(events.at(-1)).toMatchObject({ message: { text: "Bieg o 7." }, changes: [{ id: "k1" }] });
  });

  it("asked again uses the text that the server has", async () => {
    const response = await host().ask({ kind: "again", conversationId: "c1" });
    expect(openQuestion).toHaveBeenCalledWith({ kind: "again", conversationId: "c1" });
    await asked();
    expect(ask.mock.calls[0][0].text).toBe("Co jutro?");
    finish({ ok: true, text: "Nic." });
    await eventsOf(response);
  });

  it("stopped saves the text until then and keeps the card of a change that is made", async () => {
    saveAnswer.mockImplementation(async (body) => json({ message: { id: "a1", ...body }, changes: [{ id: "k1" }] }));
    const program = host();
    const response = await program.ask({ kind: "new", text: "Przesuń bieg" });
    await asked();
    program.stop!();
    expect(stop).toHaveBeenCalled();
    finish({ ok: false, reason: "stopped", text: "Przesunąłem bieg, " });
    const last = (await eventsOf(response)).at(-1);
    expect(saveAnswer).toHaveBeenCalledWith({ messageId: "a1", text: "Przesunąłem bieg…", status: "stopped" });
    expect(last).toMatchObject({ message: { status: "stopped" }, changes: [{ id: "k1" }] });
    expect(last).not.toHaveProperty("message.trouble");
  });

  it("stopped before the program has it never gets there", async () => {
    let open!: (response: Response) => void;
    openQuestion.mockReturnValue(new Promise((resolve) => (open = resolve)));
    const program = host();
    const response = program.ask({ kind: "new", text: "Co jutro?" });
    program.stop!();
    open(json(opened));
    await eventsOf(await response);
    expect(ask).not.toHaveBeenCalled();
    expect(saveAnswer).toHaveBeenCalledWith({ messageId: "a1", text: "", status: "stopped" });
  });

  it("not saved in two tries keeps the text and says so", async () => {
    saveAnswer.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(json({}, 500));
    const response = await host().ask({ kind: "new", text: "Co jutro?" });
    await asked();
    finish({ ok: true, text: "Bieg o 7." });
    expect((await eventsOf(response)).at(-1)).toMatchObject({ message: { id: "a1", text: "Bieg o 7.", unsaved: true } });
    expect(saveAnswer).toHaveBeenCalledTimes(2);
  });

  it("says what is wrong with the program", async () => {
    const response = await host().ask({ kind: "new", text: "Co jutro?" });
    await asked();
    finish({ ok: false, reason: "limit", text: "" });
    expect((await eventsOf(response)).at(-1)).toMatchObject({ message: { status: "error", trouble: "limit" } });
  });
});

it("a refusal without a connection opens connecting", () => {
  expect(host().refused!("not-connected")).toBeNull();
  expect(openConnect).toHaveBeenCalled();
});

it("an answer that nobody writes any more is loaded as broken off", () => {
  const messages = [{ id: "q1", role: "user", status: "done" }, { id: "a9", role: "assistant", status: "pending" }];
  expect(settled({ messages } as never).messages.map((m) => m.status)).toEqual(["done", "error"]);
});
