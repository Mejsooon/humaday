import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastError, dismiss } = vi.hoisted(() => ({ toastError: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError, dismiss } }));

import type { ActionResult } from "@/lib/action-result";
import { addBlock, type BlockChange, type BlockData } from "./block-change";
import { clearSaves } from "@/lib/saves";
import { afterBlockSaves, saveBlock, useBlockSaves } from "./block-saves";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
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
  act(() => clearSaves());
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
    await first.answer({ ok: false, message: SAVE_ERROR });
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
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "1"), send: async () => (sent.push("1"), fails ? { ok: false, message: SAVE_ERROR } : { ok: true }) }));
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

  it("the new series stays editable after the split is saved", async () => {
    const view = show();
    await act(async () => void saveBlock({ blockId: "b", change: add("stand-in"), splitId: "stand-in", send: async () => ({ ok: true, id: "real" }) }));
    act(() => void saveBlock({ blockId: "real", change: rename("real", "Later"), send: () => new Promise(() => {}) }));
    expect(view.result.current.blocks.map((b) => [b.id, b.title])).toEqual([["real", "Later"]]);
  });

  it("every failure has its own toast, so a closing one does not take the next with it", async () => {
    show();
    await act(async () => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: async () => null }));
    const first = toastError.mock.calls[0][1];
    await retry();
    const second = toastError.mock.calls[1][1];
    expect(second.id).not.toBe(first.id);
    // Sonner calls it late for the first toast
    await act(async () => first.onDismiss());
    expect(closingAsks()).toBe(true);
  });

  it("a change the server refused does not hold up newer ones, and only \"Ponów\" sends it again", async () => {
    const view = show(add("b", "0")(empty()));
    const refused = vi.fn(async (): Promise<ActionResult> => ({ ok: false, message: "Wybierz termin w przyszłości." }));
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "1"), send: refused }));
    expect(toastError.mock.calls[0][0]).toBe("Wybierz termin w przyszłości.");
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "2"), send: async () => ({ ok: true }) }));
    expect(refused).toHaveBeenCalledOnce();
    expect(titles(view)).toEqual(["2"]);
    expect(closingAsks()).toBe(false);
  });

  it("a refused split drops only the changes of the new series", async () => {
    const view = show(add("b", "0")(empty()));
    const split = deferred();
    const later = vi.fn(async (): Promise<ActionResult> => ({ ok: true }));
    const ofNewSeries = vi.fn(async (): Promise<ActionResult> => ({ ok: true }));
    act(() => {
      void saveBlock({ blockId: "b", change: add("new"), splitId: "new", send: () => split.promise });
      void saveBlock({ blockId: "new", change: rename("new", "x"), send: ofNewSeries });
      void saveBlock({ blockId: "b", change: rename("b", "1"), send: later });
    });
    await split.answer({ ok: false, message: "Wybierz termin w przyszłości." });
    expect(later).toHaveBeenCalledOnce();
    expect(ofNewSeries).not.toHaveBeenCalled();
    expect(titles(view)).toEqual(["1"]);
    expect(closingAsks()).toBe(false);
  });

  it("a failed save with its own way of repeating is repeated before a newer change, not dropped", async () => {
    show(add("b", "0")(empty()));
    const sent: string[] = [];
    const finish = (ok: boolean): void =>
      void saveBlock({ blockId: "b", change: rename("b", "1"), send: async () => (sent.push("finish"), ok ? { ok: true } : null), retry: () => finish(true) });
    await act(async () => finish(false));
    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "2"), send: async () => (sent.push("later"), { ok: true }) }));
    expect(sent).toEqual(["finish", "finish", "later"]);
    expect(closingAsks()).toBe(false);
  });

  it("a newer change does not send a failed delete again, only \"Ponów\" does", async () => {
    const view = show(add("b", "0")(empty()));
    const remove = vi.fn(async () => null);
    const fail = () => act(async () => void saveBlock({ blockId: "b", deletes: true, change: (d) => ({ ...d, blocks: [] }), send: remove }));
    await fail();
    expect(titles(view)).toEqual(["0"]);
    await retry();
    expect(remove).toHaveBeenCalledTimes(2);

    await act(async () => void saveBlock({ blockId: "b", change: rename("b", "1"), send: async () => ({ ok: true }) }));
    expect(remove).toHaveBeenCalledTimes(2);
    expect(titles(view)).toEqual(["1"]);
    expect(dismiss).toHaveBeenLastCalledWith(toastError.mock.calls.at(-1)![1].id);
    expect(closingAsks()).toBe(false);
  });

  it("what waited behind a failed delete goes again, unless it was counted on that delete", async () => {
    show(add("b", "0")(empty()));
    for (const creates of [false, true]) {
      toastError.mockClear();
      const removal = deferred();
      const waiting = vi.fn(async (): Promise<ActionResult> => ({ ok: true }));
      act(() => {
        void saveBlock({ blockId: "b", deletes: true, creates, change: (d) => d, send: () => removal.promise });
        void saveBlock({ blockId: "b", change: rename("b", "1"), send: waiting });
      });
      await removal.answer({ ok: false, message: SAVE_ERROR });
      await act(async () => void saveBlock({ blockId: "b", change: rename("b", "2"), send: async () => ({ ok: true }) }));
      expect(waiting).toHaveBeenCalledTimes(creates ? 0 : 1);
      // Dropped with a message, never silently
      expect(toastError).toHaveBeenCalledTimes(creates ? 2 : 1);
      expect(closingAsks()).toBe(false);
    }
  });

  it("signing out settles what is still being saved", async () => {
    show();
    const save = saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => new Promise(() => {}) });
    const waiting = afterBlockSaves("n", async () => ({ ok: true }));
    act(() => clearSaves());
    expect(await save).toBe(false);
    expect(await waiting).toMatchObject({ ok: false });
    expect(closingAsks()).toBe(false);
  });

  it("other saves wait for the block, and do not start when it was not added", async () => {
    const create = deferred();
    const action = vi.fn(async (): Promise<ActionResult> => ({ ok: true }));
    act(() => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => create.promise }));
    const waiting = afterBlockSaves("n", action);
    expect(action).not.toHaveBeenCalled();
    await create.answer({ ok: false, message: SAVE_ERROR });
    expect(await waiting).toMatchObject({ ok: false, superseded: true });
    expect(action).not.toHaveBeenCalled();
    expect(await afterBlockSaves("other", action)).toEqual({ ok: true });
  });

  it("closing the window asks during a save and after a failed one", async () => {
    expect(closingAsks()).toBe(false);
    const save = deferred();
    act(() => void saveBlock({ blockId: "n", creates: true, change: add("n"), send: () => save.promise }));
    expect(closingAsks()).toBe(true);
    await save.answer({ ok: false, message: SAVE_ERROR });
    expect(closingAsks()).toBe(true);
    await act(async () => toastError.mock.calls[0][1].onDismiss());
    expect(closingAsks()).toBe(false);
  });
});
