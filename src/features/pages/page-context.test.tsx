import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const { openRowContent, refresh, cloneDatabase, createDatabase, moveDatabaseToPage, moveRowsToDatabase, setRowValues, toast } = vi.hoisted(() => ({
  openRowContent: vi.fn(),
  refresh: vi.fn(),
  cloneDatabase: vi.fn(),
  createDatabase: vi.fn(),
  moveDatabaseToPage: vi.fn(),
  moveRowsToDatabase: vi.fn(),
  setRowValues: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("./actions", () => ({ setFavorite: vi.fn(), setRowValues }));
vi.mock("./doc-actions", () => ({ cloneDatabase, createDatabase, moveDatabaseToPage, moveRowsToDatabase, createSubpage: vi.fn(), openRowContent, savePageBody: vi.fn(async () => ({ ok: true, version: 2 })), updatePage: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import type { LoadedPage } from "./load-page";
import { MOVE_FAILED } from "./messages";
import { PageProvider, usePageContext } from "./page-context";
import { DATABASE_FAILED } from "./page-event";
import { filmsDatabase, pageWith, shoppingDatabase } from "./test-data";

const database = shoppingDatabase();
let data: LoadedPage;
const renderContext = () => renderHook(() => usePageContext(), { wrapper: ({ children }: { children: ReactNode }) => <PageProvider data={data}>{children}</PageProvider> });

beforeEach(() => {
  vi.clearAllMocks();
  data = pageWith(database);
});

it("a copied database does not show the rows of the original: until its own data arrives there is nothing to change", async () => {
  cloneDatabase.mockResolvedValue({ ok: true });
  const { result, rerender } = renderContext();
  let id = "";
  act(() => void (id = result.current.copyDatabase({ rowId: null }, database.id)));
  expect(result.current.copying(id)).toBe(true);
  expect(result.current.engine(id)).toBeUndefined();
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  vi.unstubAllGlobals();
  expect(result.current.copying(id)).toBe(true);

  data = pageWith(database, { ...database, id });
  rerender();
  expect(result.current.copying(id)).toBe(false);
  expect(result.current.engine(id)?.get().rows).toHaveLength(database.rows.length);
});

it("a database that was not created tells the editor to remove its block", async () => {
  createDatabase.mockResolvedValue({ ok: false, message: "Błąd" });
  const removedBlocks = vi.fn();
  window.addEventListener(DATABASE_FAILED, removedBlocks);
  const { result } = renderContext();
  let id = "";
  act(() => void (id = result.current.newDatabase({ rowId: null }, "table")));
  await waitFor(() => expect(removedBlocks).toHaveBeenCalledOnce());
  expect((removedBlocks.mock.calls[0][0] as CustomEvent).detail).toBe(id);
  expect(result.current.engine(id)).toBeUndefined();
  window.removeEventListener(DATABASE_FAILED, removedBlocks);
});

it("a database moves only after its cells are saved, then leaves the page with its panel", async () => {
  const order: string[] = [];
  setRowValues.mockImplementation(async () => (order.push("cell"), { ok: true }));
  moveDatabaseToPage.mockImplementation(async () => (order.push("move"), { ok: true, version: 9, target: { version: 1, block: {} } }));
  const { result } = renderContext();
  act(() => result.current.openRow({ databaseId: database.id, rowId: "c" }));
  act(() => void result.current.engine(database.id)!.actions.setCell("c", "price", 5));
  await act(async () => expect(await result.current.moveDatabase(database.id, { id: "p2", title: "Plan" })).toBe(true));
  expect(order).toEqual(["cell", "move"]);
  expect(result.current.engine(database.id)).toBeUndefined();
  expect(result.current.panel).toEqual([]);
  expect(JSON.stringify(result.current.doc.get().doc)).not.toContain(`"${database.id}"`);
  expect(toast).toHaveBeenCalledWith("Przeniesiono bazę na stronę „Plan”");
});

it("a database moved from a row to its own page stands there once, next to text typed meanwhile", async () => {
  const inner = filmsDatabase();
  const block = (id: string) => ({ id, type: "database", props: { ref: inner.id } });
  const row = { ...database.rows[0], body: [block("in-row")], bodyVersion: 4 };
  data = pageWith({ ...database, rows: [row, ...database.rows.slice(1)] });
  openRowContent.mockResolvedValue({ ok: true, databases: [inner], pages: [] });
  const { result } = renderContext();
  await act(async () => void (await result.current.loadRow(row.id)));
  expect(result.current.isOnPage(inner.id)).toBe(false);
  const typed = { id: "typed", type: "paragraph", content: "typed" };
  moveDatabaseToPage.mockImplementation(async () => {
    result.current.doc.setDoc([...result.current.doc.get().doc, typed]);
    return { ok: true, version: 5, target: { version: data.version + 1, block: block("on-page") } };
  });
  await act(async () => expect(await result.current.moveDatabase(inner.id, { id: data.page.id, title: "Dom" })).toBe(true));
  expect(moveDatabaseToPage).toHaveBeenCalledWith(inner.id, data.page.id, 4, data.version);
  expect(result.current.doc.get().doc.slice(-2)).toEqual([typed, block("on-page")]);
  expect(result.current.engine(database.id)!.get().rows.find((r) => r.id === row.id)!.body).toEqual([]);
  expect(result.current.engine(inner.id)?.get().rows).toHaveLength(inner.rows.length);
  expect(result.current.isOnPage(inner.id)).toBe(true);
});

it("a refused or lost move keeps the database on the page", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response()));
  const { result } = renderContext();
  const before = result.current.doc.get().doc;
  for (const answer of [async () => ({ ok: false, message: "Nie" }), () => Promise.reject(new Error("sieć"))]) {
    moveDatabaseToPage.mockImplementation(answer);
    await act(async () => expect(await result.current.moveDatabase(database.id, { id: "p2", title: "Plan" })).toBe(false));
    expect(result.current.engine(database.id)?.get().rows).toHaveLength(database.rows.length);
    expect(result.current.doc.get().doc).toBe(before);
  }
  expect(toast.error).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  // The general error does not say whether the database moved
  moveDatabaseToPage.mockResolvedValue({ ok: false, message: MOVE_FAILED });
  await act(async () => expect(await result.current.moveDatabase(database.id, { id: "p2", title: "Plan" })).toBe(false));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  vi.unstubAllGlobals();
});

it("rows leave with their subrows; missing columns ask first and change nothing", async () => {
  const films = filmsDatabase();
  data = pageWith(database, films);
  const missing = [{ id: "price", name: "Kwota", type: "number", rows: 5 }];
  moveRowsToDatabase.mockResolvedValueOnce({ ok: false, message: "", missing });
  const { result } = renderContext();
  const rows = () => result.current.engine(database.id)!.get().rows.map((r) => r.id);
  const to = { id: films.id, title: films.title };
  await act(async () => expect(await result.current.moveRows(database.id, to, ["a"])).toBe(false));
  expect(result.current.moveRequest).toEqual({ kind: "rows", from: database.id, ids: ["a"], to, missing });
  expect(rows()).toHaveLength(database.rows.length);
  expect(toast.error).not.toHaveBeenCalled();

  moveRowsToDatabase.mockResolvedValueOnce({ ok: true });
  await act(async () => expect(await result.current.moveRows(database.id, to, ["a"], { add: true, missing: missing as never })).toBe(true));
  expect(rows().filter((id) => id.startsWith("a"))).toEqual([]);
  expect(rows()).toContain("b1");
});
