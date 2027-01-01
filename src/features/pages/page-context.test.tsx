import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const { refresh, cloneDatabase, createDatabase, moveDatabaseToPage, moveRowsToDatabase, setRowValues, toast } = vi.hoisted(() => ({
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
vi.mock("./doc-actions", () => ({ cloneDatabase, createDatabase, moveDatabaseToPage, moveRowsToDatabase, createSubpage: vi.fn(), openRowContent: vi.fn(), savePageBody: vi.fn(async () => ({ ok: true, version: 2 })), updatePage: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import type { LoadedPage } from "./load-page";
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
  moveDatabaseToPage.mockImplementation(async () => (order.push("move"), { ok: true, version: 9 }));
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
  await waitFor(() => expect(refresh).toHaveBeenCalled());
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
