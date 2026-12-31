import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastError, dismiss } = vi.hoisted(() => ({ toastError: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError, dismiss } }));

import type { ActionResult } from "@/lib/action-result";
import { addBlock, type BlockChange, type BlockData } from "./block-change";
import { afterBlockSaves, clearBlockSaves, saveBlock, useBlockSaves } from "./block-saves";

const empty = (): BlockData => ({ blocks: [], exceptions: [], tasks: [], statuses: [], blockProjects: new Map() });
const add = (id: string, title = "Algebra") => addBlock(id, { title, categoryId: null, date: "2026-11-17", startMin: 480, durationMin: 60, recurrence: null, note: "", remind: true });
const rename = (id: string, title: string): BlockChange => (d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? { ...b, title } : b)) });

function deferred() {
  let answer: (result: ActionResult) => void = () => {};
  const promise = new Promise<ActionResult>((resolve) => (answer = resolve));
  return { promise, answer: (result: ActionResult) => act(async () => answer(result)) };
}
const show = (data = empty()) => renderHook(({ server }: { server: BlockData }) => useBlockSaves(server, server), { initialProps: { server: data } });
const titles = (view: ReturnType<typeof show>) => view.result.current.blocks.map((b) => b.title);
const retry = () => act(async () => toastError.mock.calls.at(-1)![1].action.onClick());
const closingAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

beforeEach(() => {
  act(() => clearBlockSaves());
  vi.clearAllMocks();
});

describe("block saves", () => {
  it("a new block shows at once on every screen and stays until each of them gets newer data", async () => {
    const calendar = show();
    const today = show();
    const save = deferred();
    act(() => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => save.promise }));
    expect([titles(calendar), titles(today)]).toEqual([["Algebra"], ["Algebra"]]);
    // Data loaded before the save ends does not have the block yet
    calendar.rerender({ server: empty() });
    expect(titles(calendar)).toEqual(["Algebra"]);
    await save.answer({ ok: true });
    expect(titles(calendar)).toEqual(["Algebra"]);
    const server = add("n", "From server")(empty());
    calendar.rerender({ server });
    expect([titles(calendar), titles(today)]).toEqual([["From server"], ["Algebra"]]);
    // Deleted later: the old change does not bring it back
    calendar.rerender({ server: empty() });
    expect(titles(calendar)).toEqual([]);
  });

  it("an error takes the block away, and \"Ponów\" brings it back and sends it again", async () => {
    const view = show();
    const send = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true });
    const onSaved = vi.fn();
    await act(async () => void saveBlock({ blockId: "n", creates: true, change: add("n"), send, onSaved }));
    expect(titles(view)).toEqual([]);
    expect(toastError.mock.calls[0][1].duration).toBe(Infinity);
    expect(onSaved).not.toHaveBeenCalled();
    await retry();
    expect(titles(view)).toEqual(["Algebra"]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("changes of one block go one after another; after an error they are repeated in the same order", async () => {
    const view = show(add("b", "0")(empty()));
    const sent: string[] = [];
    const first = deferred();
    act(() => {
      void saveBlock({ blockId: "b", change: rename("b", "1"), send: () => (sent.push("1"), sent.length === 1 ? first.promise : Promise.resolve({ ok: true })) });
      void saveBlock({ blockId: "b", change: rename("b", "2"), send: async () => (sent.push("2"), { ok: true }) });
    });
    expect(titles(view)).toEqual(["2"]);
    expect(sent).toEqual(["1"]);
    await first.answer({ ok: false, message: "Błąd" });
    expect(titles(view)).toEqual(["0"]);
    expect(sent).toEqual(["1"]);
    await retry();
    expect(sent).toEqual(["1", "1", "2"]);
    expect(titles(view)).toEqual(["2"]);
  });

  it("a newer change after an error sends the failed one first, so the last choice wins", async () => {
    show(add("b", "0")(empty()));
    const sent: string[] = [];
    let fails = true;
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "1"), send: async () => (sent.push("1"), fails ? { ok: false, message: "" } : { ok: true }) }));
    fails = false;
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "2"), send: async () => (sent.push("2"), { ok: true }) }));
    expect(sent).toEqual(["1", "1", "2"]);
    expect(dismiss).toHaveBeenCalled();
  });

  it("a series made by a split is changed under its real id", async () => {
    const view = show();
    const split = deferred();
    const send = vi.fn<(id: string) => Promise<ActionResult>>().mockResolvedValue({ ok: true });
    act(() => {
      void saveBlock({ blockId: "b", change: add("stand-in"), splitId: "stand-in", send: () => split.promise });
      void saveBlock({ blockId: "stand-in", change: rename("stand-in", "Later"), send });
    });
    await split.answer({ ok: true, id: "real" });
    expect(send).toHaveBeenCalledWith("real");
    expect(view.result.current.blocks.map((b) => [b.id, b.title])).toEqual([["real", "Later"]]);
  });

  it("other saves wait for the block, and do not start when it was not added", async () => {
    const create = deferred();
    const action = vi.fn(async (): Promise<ActionResult> => ({ ok: true }));
    act(() => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => create.promise }));
    const waiting = afterBlockSaves("n", action);
    expect(action).not.toHaveBeenCalled();
    await create.answer({ ok: false, message: "Błąd" });
    expect(await waiting).toMatchObject({ ok: false, superseded: true });
    expect(action).not.toHaveBeenCalled();
    expect(await afterBlockSaves("other", action)).toEqual({ ok: true });
  });

  it("closing the window asks during a save and after a failed one", async () => {
    expect(closingAsks()).toBe(false);
    const save = deferred();
    act(() => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => save.promise }));
    expect(closingAsks()).toBe(true);
    await save.answer({ ok: false, message: "Błąd" });
    expect(closingAsks()).toBe(true);
    await act(async () => toastError.mock.calls[0][1].onDismiss());
    expect(closingAsks()).toBe(false);
  });
});
