import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { savePageBody, updatePage, toastError } = vi.hoisted(() => ({ savePageBody: vi.fn(), updatePage: vi.fn(), toastError: vi.fn() }));
vi.mock("./doc-actions", () => ({ savePageBody, updatePage }));
vi.mock("./actions", () => ({ setFavorite: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import type { DocBlock, MoveAnswer } from "./doc-model";
import { createDocStore } from "./doc-store";
import type { LoadedPage } from "./load-page";
import { SAVE_ERROR } from "./messages";

const doc = (text: string, ...refs: string[]): DocBlock[] => [
  { id: "a", type: "paragraph", content: [{ type: "text", text, styles: {} }] },
  ...refs.map((ref) => ({ id: ref, type: "database", props: { ref } })),
];
const data = (content: DocBlock[], version = 1): LoadedPage => ({
  page: { id: "p1", title: "Dom", icon: "", color: "#71717a", favorite: false, cover: null, narrow: false, parent: null, rowId: null },
  doc: content,
  version,
  databases: [],
  subpages: [],
  today: "2026-12-16",
});
const moved = (version: number, target: number): MoveAnswer => ({ ok: true, version, target: { version: target, block: doc("", "b9")[1] } });
const texts = () => savePageBody.mock.calls.map(([, d, version]) => [(d as { content: { text: string }[] }[])[0].content[0].text, version]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  let version = 1;
  savePageBody.mockImplementation(async () => ({ ok: true, version: ++version }));
  updatePage.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createDocStore", () => {
  it("saves once, 600 ms after the last character, and passes the next version", async () => {
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("xa"));
    await vi.advanceTimersByTimeAsync(300);
    s.setDoc(doc("xab"));
    expect(s.get().status).toBe("saving");
    await vi.advanceTimersByTimeAsync(600);
    expect(texts()).toEqual([["xab", 1]]);
    expect(s.get().status).toBe("saved");
    s.setDoc(doc("xabc"));
    await vi.advanceTimersByTimeAsync(600);
    expect(texts()[1]).toEqual(["xabc", 2]);
  });

  it("waits for a new database to exist and tells which refs disappeared and returned", async () => {
    let ready = () => {};
    const s = createDocStore(data(doc("x", "b1")), () => new Promise<void>((ok) => (ready = ok)));
    s.setDoc(doc("x"));
    await vi.advanceTimersByTimeAsync(600);
    expect(savePageBody).not.toHaveBeenCalled();
    ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(savePageBody.mock.calls[0].slice(3)).toEqual([["b1"], []]);
    s.setDoc(doc("x", "b1"));
    await vi.advanceTimersByTimeAsync(600);
    ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(savePageBody.mock.calls[1].slice(3)).toEqual([[], ["b1"]]);
  });

  it("a lost save is sent again with the same version before any newer content", async () => {
    savePageBody.mockRejectedValueOnce(new Error("sieć"));
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("a"));
    await vi.advanceTimersByTimeAsync(600);
    expect(s.get().status).toBe("error");
    expect(s.unsaved()).toBe(true);
    s.setDoc(doc("ab"));
    await vi.advanceTimersByTimeAsync(600);
    expect(texts()).toEqual([["a", 1], ["a", 1], ["ab", 2]]);
    expect(s.get().status).toBe("saved");
    expect(s.unsaved()).toBe(false);
  });

  it("a database inserted and undone before the save goes to the trash", async () => {
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("x", "b1"));
    await vi.advanceTimersByTimeAsync(100);
    s.setDoc(doc("x"));
    await vi.advanceTimersByTimeAsync(600);
    expect(savePageBody.mock.calls[0].slice(3)).toEqual([["b1"], []]);
  });

  it("a failed title is saved again although the body right after it went through", async () => {
    updatePage.mockRejectedValueOnce(new Error("sieć"));
    const s = createDocStore(data(doc("x")), async () => {});
    s.setPage({ title: "Nowy dom" });
    s.setDoc(doc("xa"));
    await vi.advanceTimersByTimeAsync(600);
    expect(savePageBody).toHaveBeenCalledTimes(1);
    expect(s.get().status).toBe("error");
    await vi.advanceTimersByTimeAsync(5000);
    expect(updatePage).toHaveBeenCalledTimes(2);
    expect(s.get().status).toBe("saved");
  });

  it("a conflict with another tab: the text stays on screen and later saves are not sent", async () => {
    savePageBody.mockResolvedValue({ ok: false, message: "Ta strona zmieniła się w innej karcie.", code: "conflict" });
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("moje"));
    await vi.advanceTimersByTimeAsync(600);
    s.setDoc(doc("moje 2"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(savePageBody).toHaveBeenCalledTimes(1);
    expect(s.get()).toMatchObject({ status: "error", doc: doc("moje 2") });
    // Data from another tab does not replace unsaved text
    s.adopt(data(doc("cudze"), 5));
    expect(s.get().doc).toEqual(doc("moje 2"));
  });

  it("a body that is too long is not retried on its own, a shorter one is saved", async () => {
    savePageBody.mockResolvedValueOnce({ ok: false, message: "Strona jest za długa." });
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("za długo"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(savePageBody).toHaveBeenCalledTimes(1);
    expect(s.get().status).toBe("error");
    s.setDoc(doc("ok"));
    await vi.advanceTimersByTimeAsync(600);
    expect(s.get().status).toBe("saved");
  });

  it("the plan limit opens the dialog once, later edits only show a toast until a save succeeds", async () => {
    const limit = { ok: false, message: "Masz już 3 z 3 baz danych", limit: "pages" };
    const opened = () => vi.mocked(window.dispatchEvent).mock.calls.filter(([e]) => e.type === "rhytm:limit").length;
    savePageBody.mockResolvedValueOnce(limit).mockResolvedValueOnce(limit);
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("a"));
    await vi.advanceTimersByTimeAsync(600);
    expect([opened(), toastError.mock.calls.length]).toEqual([1, 0]);
    s.setDoc(doc("ab"));
    await vi.advanceTimersByTimeAsync(600);
    expect([opened(), toastError.mock.calls.length]).toEqual([1, 1]);
    s.setDoc(doc("abc"));
    await vi.advanceTimersByTimeAsync(600);
    savePageBody.mockResolvedValueOnce(limit);
    s.setDoc(doc("abcd"));
    await vi.advanceTimersByTimeAsync(600);
    expect(opened()).toBe(2);
  });

  it("new content from the server recreates the editor, our own saved content and a late response do not", async () => {
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("moje"));
    await vi.advanceTimersByTimeAsync(600);
    s.adopt(data(doc("x"), 1));
    s.adopt(data(doc("moje"), 2));
    expect(s.get().start.revision).toBe(0);
    s.adopt(data(doc("cudze"), 3));
    expect(s.get()).toMatchObject({ start: { revision: 1, doc: doc("cudze") }, doc: doc("cudze") });
  });

  it("a failed title returns to the queue and does not overwrite a newer one", async () => {
    updatePage.mockResolvedValueOnce({ ok: false, message: SAVE_ERROR });
    const s = createDocStore(data(doc("x")), async () => {});
    s.setPage({ title: "Dom 1" });
    await vi.advanceTimersByTimeAsync(600);
    s.setPage({ title: "Dom 2" });
    await vi.advanceTimersByTimeAsync(600);
    expect(updatePage.mock.calls.map(([, p]) => p)).toEqual([{ title: "Dom 1" }, { title: "Dom 2" }]);
    expect(s.get()).toMatchObject({ status: "saved", page: { title: "Dom 2" } });
  });

  it("a database moved out leaves the content; text typed meanwhile stays and saves on top of the new version", async () => {
    const s = createDocStore(data(doc("x", "b1", "b2")), async () => {});
    s.setDoc(doc("before", "b1", "b2"));
    let answer: (v: MoveAnswer) => void = () => {};
    const move = vi.fn(() => new Promise<MoveAnswer>((ok) => (answer = ok)));
    const done = s.detach("b1", move);
    await vi.advanceTimersByTimeAsync(0);
    expect(texts()).toEqual([["before", 1]]);
    expect(move).toHaveBeenCalledWith(2);
    s.setDoc(doc("during", "b1", "b2"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(savePageBody).toHaveBeenCalledTimes(1);
    const { revision } = s.get().start;
    answer(moved(3, 9));
    expect(await done).toMatchObject({ ok: true, version: 3 });
    expect(s.get().doc).toEqual(doc("during", "b2"));
    expect(s.get().start).toEqual({ revision: revision + 1, doc: doc("during", "b2") });
    await vi.advanceTimersByTimeAsync(600);
    expect(savePageBody.mock.calls[1].slice(0, 3)).toEqual(["p1", doc("during", "b2"), 3]);
  });

  it("a database moved in joins the text typed meanwhile, which saves on top of the new version", async () => {
    const s = createDocStore(data(doc("x")), async () => {});
    s.setDoc(doc("before"));
    let answer: (v: MoveAnswer) => void = () => {};
    const move = vi.fn(() => new Promise<MoveAnswer>((ok) => (answer = ok)));
    const done = s.attach(move);
    await vi.advanceTimersByTimeAsync(0);
    expect(move).toHaveBeenCalledWith(2);
    s.setDoc(doc("during"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(texts()).toEqual([["before", 1]]);
    answer(moved(7, 3));
    await done;
    expect(s.get().start.doc).toEqual(doc("during", "b9"));
    await vi.advanceTimersByTimeAsync(600);
    expect(savePageBody.mock.calls[1].slice(0, 3)).toEqual(["p1", doc("during", "b9"), 3]);
    expect(s.get().status).toBe("saved");
  });

  it("server data that came before the answer already has the moved database: it stays one", async () => {
    const s = createDocStore(data(doc("x")), async () => {});
    await s.attach(async () => (s.adopt(data(doc("x", "b9"), 2)), moved(7, 2)));
    expect(s.get().doc).toEqual(doc("x", "b9"));
  });

  it("a move that failed or cannot start leaves the database in its place", async () => {
    const s = createDocStore(data(doc("x", "b1")), async () => {});
    for (const result of [{ ok: false as const, message: "Nie" }, null]) expect(await s.detach("b1", async () => result)).toEqual(result);
    savePageBody.mockResolvedValue({ ok: false, message: "Konflikt", code: "conflict" });
    s.setDoc(doc("mine", "b1"));
    const move = vi.fn();
    expect(await s.detach("b1", move)).toMatchObject({ ok: false });
    expect(move).not.toHaveBeenCalled();
    expect(s.get().doc).toEqual(doc("mine", "b1"));
  });
});
