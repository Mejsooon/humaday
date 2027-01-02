import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { actions, toast, refresh } = vi.hoisted(() => ({
  actions: Object.fromEntries(
    [
      "addColumn", "addOption", "copyRows", "deleteColumn", "deletePageRows", "importRows", "insertRow", "movePageRows", "reorderFields", 
      "saveColumn", "saveRowBody", "saveTableSettings", "setRowValues", "fillDatabase", "setDatabase", "setRowIcon",
    ].map((n) => [n, vi.fn()]),
  ) as Record<string, ReturnType<typeof vi.fn>>,
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
  refresh: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("./actions", () => actions);
vi.mock("./doc-actions", () => actions);

import { suggestMapping } from "./csv";
import { createDatabaseStore } from "./database-store";
import type { DocBlock, MoveAnswer } from "./doc-model";
import { draftOf, emptyDraft, importPlan, newView, visibleTree } from "./page-model";
import { TODAY, filmsDatabase, emptyDatabase, shoppingDatabase } from "./test-data";

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => new Response()));
  for (const a of Object.values(actions)) a.mockResolvedValue({ ok: true });
  actions.saveRowBody.mockImplementation(async (_id, _b, version: number) => ({ ok: true, version: version + 1 }));
  actions.copyRows.mockResolvedValue({ ok: true, bodies: {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = (data = shoppingDatabase()) => {
  const engine = createDatabaseStore(data, TODAY, refresh);
  return {
    get s() {
      return engine.get();
    },
    adopt: engine.adopt,
    leave: engine.leave,
    unsaved: engine.unsaved,
    engine,
  };
};
type Db = ReturnType<typeof start>;
const row = (e: Db, id: string) => e.s.rows.find((r) => r.id === id);
// Flushes the save queue without moving the clock
const settle = () => vi.advanceTimersByTimeAsync(0);
const pause = () => vi.advanceTimersByTimeAsync(700);
const content = (text: string): DocBlock[] => [{ id: "k1", type: "paragraph", content: [{ type: "text", text, styles: {} }] }];

function holdBack(action: ReturnType<typeof vi.fn>, result: unknown = { ok: true }) {
  const release: (() => void)[] = [];
  action.mockImplementation(() => new Promise((ok) => release.push(() => ok(result))));
  return release;
}

it("a cell and the body of the same row save separately and both stay", async () => {
  const e = start();
  e.s.setBody("a1", content("nowa"));
  void e.s.setCell("a1", "price", 10000);
  void e.s.setCell("a1", "desc", "Meble");
  await settle();
  await pause();
  expect(actions.setRowValues.mock.calls.map((c) => c[1])).toEqual([{ a1: { price: 10000 } }, { a1: { desc: "Meble" } }]);
  expect(actions.saveRowBody).toHaveBeenCalledWith("a1", content("nowa"), 0, [], []);
  expect(row(e, "a1")).toMatchObject({ values: { price: 10000, desc: "Meble" }, body: content("nowa"), bodyVersion: 1 });
});

it("the second body save uses the version from the first", async () => {
  const e = start();
  for (const t of ["a", "ab"]) {
    e.s.setBody("a1", content(t));
    e.s.flushBody();
  }
  await pause();
  expect(actions.saveRowBody.mock.calls.map((c) => c[2])).toEqual([0, 1]);
});

it("a failed save undoes only its own change", async () => {
  const release = holdBack(actions.setRowValues, { ok: false, message: "Nie udało się." });
  const e = start();
    void e.s.setCell("c", "desc", "x");
  void e.s.moveField("saved", 0);
  await settle();
  expect(row(e, "c")!.values.desc).toBe("x");
  release[0]();
  await settle();
  expect(row(e, "c")!.values.desc).toBe("Używany, z jednym obiektywem");
  expect(e.s.fields[0].id).toBe("saved");
  expect(toast.error.mock.calls[0][0]).toBe("Nie udało się.");
});

it("new server data loses neither queued changes nor ones confirmed a moment ago", async () => {
  const e = start();
  void e.s.setCell("c", "price", 1);
  await settle();
  const release = holdBack(actions.setRowValues);
  void e.s.setCell("d", "price", 2);
  await settle();
  e.s.setBody("e", content("piszę"));
  // The server read the database before both saves
  const fresh = shoppingDatabase();
  fresh.title = "Nowa nazwa";
  e.adopt(fresh);
  expect([row(e, "c")!.values.price, row(e, "d")!.values.price, row(e, "e")!.body]).toEqual([1, 2, content("piszę")]);
  expect(e.s.title).toBe("Nowa nazwa");
  release[0]();
  await settle();
});

it("a new row has its id at once, so a child, a cell and a body can follow right away", async () => {
  const e = start();
  const { id } = e.s.addRow({ name: " Dywan " });
  e.s.addRow({ name: "Mały", parentId: id });
  void e.s.setCell(id, "price", 5);
  e.s.setBody(id, content("opis"));
  await settle();
  await pause();
  expect(actions.insertRow.mock.calls.map((c) => [c[1].id === id, c[1].parentId, c[1].values])).toEqual([
    [true, null, { name: "Dywan", st: "st-kupione" }],
    [false, id, { name: "Mały", st: "st-kupione" }],
  ]);
  expect(actions.saveRowBody).toHaveBeenCalledWith(id, content("opis"), 0, [], []);
  expect(e.s.rows.at(-1)!.parentId).toBe(id);
});

it("a body changed in another tab: the save is rejected and the text stays on screen", async () => {
  actions.saveRowBody.mockImplementation(async (_id, _b, version: number) => (version === 3 ? { ok: true, version: 4 } : { ok: false, message: "Ta treść zmieniła się w innej karcie.", code: "conflict" }));
  const e = start();
  e.s.setBody("a1", content("moje"));
  await pause();
  expect(row(e, "a1")!.body).toEqual(content("moje"));
  // A background refresh must not turn a conflict into a silent overwrite
  const fresh = shoppingDatabase();
  Object.assign(fresh.rows.find((r) => r.id === "a1")!, { bodyVersion: 3, body: content("cudze") });
  e.adopt(fresh);
  e.s.setBody("a1", content("moje 2"));
  await pause();
  expect(actions.saveRowBody.mock.calls.map((c) => c[2])).toEqual([0, 0]);
  expect(toast.error).toHaveBeenCalledTimes(2);
});

it("deleting takes the children along and says nothing", async () => {
  const e = start();
  void e.s.deleteRows(["a", "a2"]);
  await settle();
  expect(e.s.rows.some((r) => r.id.startsWith("a"))).toBe(false);
  expect(actions.deletePageRows).toHaveBeenCalledWith(["a"]);
  expect(toast).not.toHaveBeenCalled();
});

it("a type change or a column deletion clears its values and filters, and a failed one returns them", async () => {
  const e = start();
  e.s.setSettings({ filters: [{ field_id: "price", op: "gte", value: 1 }], hidden_field_ids: ["price"] });
  await pause();
  const before = e.s;
  const priceField = before.fields.find((f) => f.id === "price")!;
  actions.saveColumn.mockResolvedValueOnce({ ok: false, message: "Nie udało się." });
  void e.s.saveField("price", { ...draftOf(priceField), name: "Kiedy", type: "date" });
  expect(row(e, "a1")!.values.price).toBeUndefined();
  expect(e.s.settings.filters).toEqual([]);
  await settle();
  expect([e.s.fields, e.s.rows, e.s.settings]).toEqual([before.fields, before.rows, before.settings]);

  void e.s.deleteField("price");
  await settle();
  expect(e.s.settings).toMatchObject({ filters: [], hidden_field_ids: [] });
  expect(e.s.fields.some((f) => f.id === "price")).toBe(false);
  expect(await e.s.deleteField("name")).toBe(false);
});

it("a copy lands below the original, with its children and the suffix", async () => {
  const e = start();
  void e.s.duplicate(["b", "b1", "c"]);
  await settle();
  const { fields, rows } = e.s;
  const t = visibleTree(fields, rows, { query: "", filters: [], sort: [], expanded: new Set(), today: "2026-11-17" });
  expect(t.nodes.map((n) => [n.row.values.name, n.children.length])).toEqual([
    ["Remont mieszkania", 4], ["Stanowisko do pracy", 3], ["Stanowisko do pracy (kopia)", 3], ["Aparat", 0], ["Aparat (kopia)", 0], ["Rower gravel", 0], ["Zegarek do biegania", 0],
  ]);
});

it("the plan limit opens the dialog for a copy, and only once while a row body is being written", async () => {
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  const limit = { ok: false, message: "Masz już 3 z 3 baz danych", limit: "pages" };
  actions.copyRows.mockResolvedValue(limit);
  const e = start();
  void e.s.duplicate(["c"]);
  await settle();
  expect(dispatchEvent).toHaveBeenCalledTimes(1);
  expect(toast.error).not.toHaveBeenCalled();

  actions.saveRowBody.mockResolvedValue(limit);
  e.s.setBody("a1", content("a"));
  await pause();
  e.s.setBody("a1", content("ab"));
  await pause();
  expect(dispatchEvent).toHaveBeenCalledTimes(2);
  expect(toast.error).toHaveBeenCalled();
});

it("a new Status column gives everyone the first option, and only what the screen does not show gets a notice", async () => {
  const e = start();
  const options = [{ id: "o1", label: "Do zrobienia", color: "#3f7350" }];
  void e.s.addField({ ...emptyDraft(), name: "Etap", type: "status", options });
  await settle();
  const field = e.s.fields.at(-1)!;
  expect(e.s.rows.every((r) => r.values[field.id] === "o1")).toBe(true);
  expect(toast).not.toHaveBeenCalled();
  void e.s.addField({ ...emptyDraft(), name: "Termin", type: "date", calendar: true });
  await settle();
  expect(toast.mock.calls).toEqual([["Daty z kolumny „Termin” widać w Kalendarzu"]]);
});

it("settings save once after a series of changes", async () => {
  const e = start();
  for (const value of ["2", "20", "200"]) e.s.setSettings({ filters: [{ field_id: "price", op: "gte", value }] });
  e.s.setWidth("desc", 9999);
  await pause();
  expect(actions.saveTableSettings).toHaveBeenCalledTimes(1);
  expect(actions.saveTableSettings.mock.calls[0][1]).toMatchObject({ version: 2, views: [{ filters: [{ value: "200" }] }, { filters: [] }, { name: "Zbieram" }], column_widths: { name: 274, desc: 640 } });
});

it("import adds columns, options and rows", async () => {
  const e = start();
  const csv = { header: ["Rzecz", "Status", "Uwagi"], rows: [["Lampa", "Nowy", "x"]] };
  const plan = importPlan(csv, suggestMapping(csv.header, e.s.fields), e.s.fields, e.s.rows, true);
  void e.s.importRows(plan);
  await settle();
  const [, sentPlan] = actions.importRows.mock.calls[0];
  expect(sentPlan.columns).toEqual(["name", "st", plan.newFields[0].id]);
  expect(sentPlan.rows[0].cells).toEqual(["Lampa", plan.newOptions.st[0].id, "x"]);
  expect(toast.mock.calls[0][0]).toBe("Dodano 1 wiersz z pliku");
});

it("next episode", async () => {
  const e = start(filmsDatabase());
  void e.s.episode("r0", "next");
  await settle();
  expect(row(e, "r0")!.values.odc).toBe(5);
});

// Behaves like save_row_body; `dropResponses` = the save arrived but the response did not
function bodyDatabase() {
  const db = { body: "[]", version: 0, dropResponses: 0 };
  actions.saveRowBody.mockImplementation(async (_id, b: DocBlock[], version: number) => {
    const s = JSON.stringify(b);
    if (s !== db.body) {
      if (version !== db.version) return { ok: false, message: "Ta treść zmieniła się w innej karcie.", code: "conflict" };
      db.body = s;
      db.version += 1;
    }
    if (db.dropResponses-- > 0) throw new Error("fetch failed");
    return { ok: true, version: db.version };
  });
  return db;
}

it("a lost response to a body save neither makes a conflict nor blocks the next saves", async () => {
  const db = bodyDatabase();
  db.dropResponses = 2;
  const e = start();
  for (const t of ["Ala", "Ala ma", "Ala ma kota", "Ala ma kota i psa"]) {
    e.s.setBody("a1", content(t));
    await pause();
  }
  expect(JSON.parse(db.body)).toEqual(content("Ala ma kota i psa"));
  expect(row(e, "a1")!.body).toEqual(content("Ala ma kota i psa"));
  expect(toast.error).toHaveBeenCalledTimes(2);
});

it("a lost response and then another tab: a real conflict still does not overwrite, also after fresh data", async () => {
  for (const refreshed of [false, true]) {
    const db = bodyDatabase();
    db.dropResponses = 1;
    const e = start();
    e.s.setBody("a1", content("Ala"));
    await pause();
    Object.assign(db, { body: JSON.stringify(content("cudze")), version: 2 });
    if (refreshed) {
      const fresh = shoppingDatabase();
      Object.assign(fresh.rows.find((r) => r.id === "a1")!, { bodyVersion: 2, body: content("cudze") });
      e.adopt(fresh);
    }
    for (const t of ["Ala ma", "Ala ma kota"]) {
      e.s.setBody("a1", content(t));
      await pause();
    }
    expect(JSON.parse(db.body)).toEqual(content("cudze"));
    expect(row(e, "a1")!.body).toEqual(content("Ala ma kota"));
    await e.leave();
  }
});

it("fresh data holding our unanswered save is not a conflict", async () => {
  const db = bodyDatabase();
  db.dropResponses = 1;
  const e = start();
  e.s.setBody("a1", content("Ala"));
  await pause();
  const fresh = shoppingDatabase();
  Object.assign(fresh.rows.find((r) => r.id === "a1")!, { bodyVersion: 1, body: content("Ala") });
  e.adopt(fresh);
  e.s.setBody("a1", content("Ala ma"));
  await pause();
  expect(JSON.parse(db.body)).toEqual(content("Ala ma"));
});

it("an error without a response refetches the data, but only once the network is back; a retried row keeps its id", async () => {
  const network = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(new Response());
  vi.stubGlobal("fetch", network);
  actions.insertRow.mockRejectedValueOnce(new Error("fetch failed"));
  const e = start();
  void e.s.addRow({ name: "Lampa" });
  await settle();
  expect(e.s.rows.some((r) => r.values.name === "Lampa")).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
  void e.s.addRow({ name: "lampa" });
  await settle();
  const ids = actions.insertRow.mock.calls.map((c) => c[1].id);
  expect(ids[1]).toBe(ids[0]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(refresh).toHaveBeenCalledTimes(1);
  // After fresh data this is a new row
  actions.insertRow.mockRejectedValueOnce(new Error("fetch failed"));
  void e.s.addRow({ name: "Stolik" });
  await settle();
  e.adopt(shoppingDatabase());
  void e.s.addRow({ name: "Stolik" });
  await settle();
  expect(actions.insertRow.mock.calls[3][1].id).not.toBe(actions.insertRow.mock.calls[2][1].id);
});

const CSV = { header: ["Rzecz", "Status", "Uwagi"], rows: [["Lampa", "Nowy", "x"]] };
const plan = (e: Db, csv = CSV) => importPlan(csv, suggestMapping(csv.header, e.s.fields), e.s.fields, e.s.rows, false);

it("an import repeated after a lost response uses the same ids, another file gets new ones", async () => {
  actions.importRows.mockRejectedValueOnce(new Error("fetch failed")).mockRejectedValueOnce(new Error("fetch failed"));
  const e = start();
  void e.s.importRows(plan(e));
  await settle();
  void e.s.importRows(plan(e));
  await settle();
  expect(actions.importRows.mock.calls[1][1]).toEqual(actions.importRows.mock.calls[0][1]);
  void e.s.importRows(plan(e, { ...CSV, rows: [["Sofa", "Nowy", "x"]] }));
  await settle();
  expect(actions.importRows.mock.calls[2][1].rows[0].id).not.toBe(actions.importRows.mock.calls[0][1].rows[0].id);
});

it("a stale screen (code stale) refetches the data and drops the change", async () => {
  actions.setRowValues.mockResolvedValue({ ok: false, message: "Tego wiersza już nie ma.", code: "stale" });
  const e = start();
  void e.s.setCells(["c", "d"], "desc", "x");
  await settle();
  expect([row(e, "c")!.values.desc, refresh.mock.calls.length]).toEqual(["Używany, z jednym obiektywem", 1]);
  expect(toast).not.toHaveBeenCalled();
});

it("a new option from a cell: the screen takes the one the database chose, and after an error nothing stays", async () => {
  actions.addOption.mockImplementation(async (_f, o) => ({ ok: true, option: { ...o, id: "z-drugiej-karty" } }));
  const e = start();
  void e.s.createOption("st", " Pilne ", ["c"]);
  await settle();
  expect(actions.addOption).toHaveBeenCalledWith("st", expect.objectContaining({ label: "Pilne" }), ["c"]);
  const options = () => e.s.fields.find((f) => f.id === "st")!.config.options!.map((o) => o.id);
  expect([row(e, "c")!.values.st, options().at(-1)]).toEqual(["z-drugiej-karty", "z-drugiej-karty"]);
  const before = [options(), row(e, "d")!.values.st];
  actions.addOption.mockResolvedValue({ ok: false, message: "Tego wiersza już nie ma.", code: "stale" });
  void e.s.createOption("st", "Inna", ["d"]);
  await settle();
  expect([options(), row(e, "d")!.values.st]).toEqual(before);
});

it("an old record with an open view moves to the new shape as a whole", async () => {
  const data = shoppingDatabase();
  const view = { id: "v1", name: "Drogie", filters: [], sort: [], group_by: null, layout: "table", hidden_field_ids: [] };
  data.settings = { views: [view], active_view_id: "v1", sort: [{ field_id: "price", dir: "asc" }], filters: [] };
  const e = start(data);
  e.s.setSettings({ sort: [{ field_id: "desc", dir: "desc" }] });
  await pause();
  expect(actions.saveTableSettings.mock.calls[0][1]).toMatchObject({
    version: 2,
    active_view_id: "v1",
    views: [{ id: "all", name: "Tabela", sort: [{ field_id: "price", dir: "asc" }] }, { id: "v1", name: "Drogie", sort: [{ field_id: "desc", dir: "desc" }] }],
  });
});

it("a row without a name is new every time and hides the box of a new database", async () => {
  const e = start(emptyDatabase());
  expect(e.s.fresh).toBe(true);
  const a = e.s.addRow();
  const b = e.s.addRow();
  await settle();
  expect(a.id).not.toBe(b.id);
  expect([e.s.fresh, e.s.rows.map((r) => r.values)]).toEqual([false, [{}, {}]]);
  expect(actions.setDatabase).toHaveBeenCalledWith("pusta", { fresh: false });
});

it("a template replaces the columns, and when the server rejects it the previous database returns", async () => {
  const e = start(emptyDatabase());
  const view = newView("table");
  const data = { title: "Filmy", settings: { version: 2 as const, views: [view], active_view_id: view.id, column_widths: {} }, fields: filmsDatabase().fields, rows: [], toast: "Dodano" };
  actions.fillDatabase.mockResolvedValueOnce({ ok: false, message: "Ta baza ma już wiersze.", code: "stale" });
  void e.s.start(data);
  expect(e.s.fields).toHaveLength(8);
  await settle();
  expect([e.s.title, e.s.fresh, e.s.fields.length]).toEqual(["", true, 1]);
  void e.s.start(data);
  await settle();
  expect([e.s.title, e.s.fresh, e.s.fields.length]).toEqual(["Filmy", false, 8]);
});

it("unsaved changes are visible and leaving saves them", async () => {
  const e = start();
  expect(e.unsaved()).toBe(false);
  e.s.setBody("a1", content("ostatnie znaki"));
  expect(e.unsaved()).toBe(true);
  expect(await e.leave()).toBe(true);
  expect(actions.saveRowBody).toHaveBeenCalledTimes(1);
  expect([e.unsaved(), await e.leave()]).toEqual([false, false]);
});

it("moving rows saves places, parents, group values and the sorting at once", async () => {
  const data = shoppingDatabase();
  const sort = [{ field_id: "name", dir: "asc" as const }];
  data.settings = { ...(data.settings as object), views: [newView("table")].map((v) => ({ ...v, id: "v0", sort })) };
  const e = start(data);
  const move = { ids: ["a1"], positions: { a1: 12, e: 11 }, parents: { a1: null }, values: { a1: { st: "st-kupione", desc: null } }, unsort: true };
  void e.s.moveRows(move);
  expect(e.s.rows.at(-1)).toMatchObject({ id: "a1", parentId: null, position: 12, values: { st: "st-kupione" } });
  expect(e.s.settings.sort).toEqual([]);
  await settle();
  expect(actions.movePageRows).toHaveBeenCalledTimes(1);
  expect(actions.movePageRows.mock.calls[0][1]).toMatchObject({ positions: move.positions, parents: move.parents, values: move.values, settings: { views: [{ sort: [] }] } });
  expect(toast.mock.calls).toEqual([["Sortowanie wyłączone"]]);
});

it("a failed move returns the rows to their places", async () => {
  actions.movePageRows.mockResolvedValue({ ok: false, message: "Nie udało się." });
  const e = start();
  void e.s.moveRows({ ids: ["c"], positions: { c: 12 }, parents: { c: "a" }, values: {}, unsort: false });
  expect(row(e, "c")!.parentId).toBe("a");
  await settle();
  expect(row(e, "c")).toMatchObject({ parentId: null, position: 9 });
  expect(toast.error).toHaveBeenCalled();
});

it("a database moved out of a row body: later typing neither writes its block back nor loses text", async () => {
  const withBlock = (text: string): DocBlock[] => [...content(text), { id: "k2", type: "database", props: { ref: "inner" } }];
  const data = shoppingDatabase();
  Object.assign(data.rows.find((r) => r.id === "c")!, { body: withBlock("a"), bodyVersion: 1 });
  const e = start(data);
  let answer: (v: MoveAnswer) => void = () => {};
  const done = e.engine.detach("c", "inner", () => new Promise<MoveAnswer>((ok) => (answer = ok)));
  await settle();
  e.s.setBody("c", withBlock("b"));
  await pause();
  expect(actions.saveRowBody).not.toHaveBeenCalled();
  answer({ ok: true, version: 2, target: { version: 1, block: { id: "x", type: "database" } } });
  await done;
  expect(row(e, "c")!.body).toEqual(content("b"));
  await pause();
  expect(actions.saveRowBody.mock.calls[0].slice(0, 3)).toEqual(["c", content("b"), 2]);
});

it("rows moved away do not come back with stale server data, but do when they are moved back", async () => {
  const e = start();
  e.engine.dropRows(["c"]);
  e.adopt(shoppingDatabase());
  expect(row(e, "c")).toBeUndefined();
  e.engine.expectRows(["c"]);
  e.adopt(shoppingDatabase());
  expect(row(e, "c")).toBeDefined();
});
