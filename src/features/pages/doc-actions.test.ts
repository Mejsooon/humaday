import { beforeEach, expect, it, vi } from "vitest";
import { fakeTable } from "@/test-utils/fake-supabase";

const { getUser, from, rpc, refresh } = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn(), rpc: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, from, rpc }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ refresh }));

import { createBlankPage, createSubpage, duplicatePage, fillDatabase, moveDatabaseToPage, moveRowsToDatabase, restoreDatabase, savePageBody, setDatabase, setRowIcon, updatePage } from "./doc-actions";

const id = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let tables: Record<string, ReturnType<typeof fakeTable>>;
beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  rpc.mockResolvedValue({ data: null, error: null });
  tables = {
    pages: fakeTable({ single: { id: id(1), position: 4, title: "Dom" } }),
    page_blocks: fakeTable({ single: { content: { title: "Stary", fresh: true, settings: { version: 2 } } } }),
    page_rows: fakeTable({ data: [{ id: id(3) }] }),
  };
  from.mockImplementation((n: string) => tables[n]);
});

it("without a session the actions send to sign-in", async () => {
  getUser.mockResolvedValue({ data: { user: null } });
  for (const action of [() => createBlankPage(), () => savePageBody(id(1), [], 0, [], []), () => duplicatePage(id(1)), () => restoreDatabase(id(2))]) await expect(action()).rejects.toThrow("REDIRECT:/logowanie");
});

it("a blank page goes to the end of the list and refreshes the sidebar; a subpage knows its parent and row and leaves the sidebar alone", async () => {
  expect(await createBlankPage()).toEqual({ ok: true, id: id(1) });
  expect(tables.pages.insert).toHaveBeenCalledWith({ title: "", icon: "", body: [], position: 5, parent_id: null, row_id: null });
  expect(refresh).toHaveBeenCalledTimes(1);
  await createSubpage(id(1), id(3));
  expect(tables.pages.insert).toHaveBeenLastCalledWith(expect.objectContaining({ parent_id: id(1), row_id: id(3) }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect((await createSubpage("x", null)).ok).toBe(false);
});

it("document: a conflict and a missing page have codes, a plan limit has its kind", async () => {
  rpc.mockResolvedValue({ data: 3, error: null });
  expect(await savePageBody(id(1), [], 2, [id(2)], [])).toEqual({ ok: true, version: 3 });
  for (const [error, result] of [
    [{ message: "body_conflict" }, { code: "conflict" }],
    [{ code: "P0002", message: "Nie znaleziono strony" }, { code: "stale" }],
    [{ message: "limit_free:pages" }, { limit: "pages" }],
  ] as const) {
    rpc.mockResolvedValue({ data: null, error });
    expect(await savePageBody(id(1), [], 2, [], [id(2)])).toMatchObject({ ok: false, ...result });
  }
});

it("page header: a bad icon or cover is rejected", async () => {
  expect(await updatePage(id(1), { title: " Dom ", icon: "emoji:🏠", cover: 5, narrow: true })).toEqual({ ok: true });
  expect(tables.pages.update).toHaveBeenCalledWith({ title: "Dom", icon: "emoji:🏠", cover: 5, narrow: true });
  for (const bad of [{ icon: "▦" }, { cover: 6 }, { title: "x".repeat(201) }]) expect((await updatePage(id(1), bad)).ok).toBe(false);
  expect(tables.pages.update).toHaveBeenCalledTimes(1);
});

it("the database title does not touch its views", async () => {
  expect(await setDatabase(id(2), { title: "Nowy" })).toEqual({ ok: true });
  expect(tables.page_blocks.update).toHaveBeenCalledWith({ content: { title: "Nowy", fresh: true, settings: { version: 2 } } });
});

it("template or CSV: checked values, columns in order; a database with rows refuses", async () => {
  const [N, C] = [id(10), id(11)];
  const view = { id: "v", name: "Tabela", icon: "", layout: "table" as const, filters: [], sort: [], hidden_field_ids: [], group_by: null, date_field: null, hide_title: false, grouping: null };
  const data = {
    title: "Zakupy",
    settings: { version: 2 as const, views: [view], active_view_id: "v", column_widths: {} },
    fields: [
      { id: C, name: "Cena", type: "number" as const, config: {}, position: 1, isTitle: false },
      { id: N, name: "Nazwa", type: "text" as const, config: {}, position: 0, isTitle: true },
    ],
    columns: [N, C],
    rows: [{ id: id(20), parentId: null, position: 0, cells: ["Lampa", "dużo"] }],
  };
  expect(await fillDatabase(id(2), data)).toEqual({ ok: true });
  const { p_fields, p_rows, p_content } = rpc.mock.calls[0][1];
  expect(p_fields.map((f: { name: string }) => f.name)).toEqual(["Nazwa", "Cena"]);
  expect(p_rows).toEqual([{ id: id(20), parent_id: null, position: 0, values: { [N]: "Lampa" } }]);
  expect(p_content).toMatchObject({ title: "Zakupy", fresh: false });
  expect((await fillDatabase(id(2), { ...data, fields: [data.fields[0]] })).ok).toBe(false);
  rpc.mockResolvedValue({ data: null, error: { message: "database_not_empty" } });
  expect(await fillDatabase(id(2), data)).toMatchObject({ ok: false, code: "stale" });
});

it("an icon for a row that is gone, and a database whose row is in the trash", async () => {
  tables.page_rows = fakeTable({ data: [] });
  expect(await setRowIcon(id(3), "")).toMatchObject({ ok: false, code: "stale" });
  tables.page_blocks = fakeTable({ error: { message: "parent_in_trash", details: "Kuchnia" } });
  expect(await restoreDatabase(id(2))).toEqual({ ok: false, message: "Najpierw przywróć wiersz „Kuchnia”." });
});

it("moving a database sends both versions; every refusal says why and refreshes nothing", async () => {
  tables.pages = fakeTable({ single: { body_version: 7 } });
  const block = { id: "b", type: "database" };
  rpc.mockResolvedValue({ data: { version: 5, target_version: 8, block }, error: null });
  expect(await moveDatabaseToPage(id(2), id(1), 4)).toEqual({ ok: true, version: 5, target: { version: 8, block } });
  expect(rpc).toHaveBeenCalledWith("move_page_database", { p_id: id(2), p_page_id: id(1), p_version: 4, p_target_version: 7 });
  await moveDatabaseToPage(id(2), id(1), 4, 6);
  expect(rpc).toHaveBeenLastCalledWith("move_page_database", { p_id: id(2), p_page_id: id(1), p_version: 4, p_target_version: 6 });
  refresh.mockClear();
  const messages = new Set<string>();
  const errors = [{ message: "body_conflict" }, { code: "P0002", message: "target_missing" }, { message: "same_place" }, { message: "target_inside" }, { code: "P0002", message: "Nie znaleziono bazy" }, { code: "23514", message: "check" }, { message: "x" }];
  for (const error of errors) {
    rpc.mockResolvedValue({ data: null, error });
    const result = await moveDatabaseToPage(id(2), id(1), 4);
    messages.add(result.ok ? "" : result.message);
  }
  expect([messages.size, messages.has("")]).toEqual([errors.length, false]);
  expect(refresh).not.toHaveBeenCalled();
});

it("moving rows: missing columns come back as a question, and the answer goes with the list the person saw", async () => {
  const missing = [{ id: id(9), name: "Cena", type: "number" as const, rows: 2 }];
  rpc.mockResolvedValue({ data: { missing }, error: null });
  expect(await moveRowsToDatabase(id(2), id(4), [id(3)])).toMatchObject({ ok: false, missing });
  expect(rpc).toHaveBeenLastCalledWith("move_rows_to_database", { p_from: id(2), p_to: id(4), p_ids: [id(3)], p_missing: null, p_add: true });
  expect(refresh).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: { moved: 1 }, error: null });
  expect(await moveRowsToDatabase(id(2), id(4), [id(3)], { add: false, missing })).toEqual({ ok: true });
  expect(rpc).toHaveBeenLastCalledWith("move_rows_to_database", expect.objectContaining({ p_missing: missing, p_add: false }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect((await moveRowsToDatabase(id(2), id(4), [])).ok).toBe(false);
});
