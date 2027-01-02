// Commands on several blocks, in a real editor without a screen
import { BlockNoteEditor } from "@blocknote/core";
import { expect, it, vi } from "vitest";

import { refTracker, type DocBlock } from "../doc-model";
import { schema, type Editor } from "./blocks";
import { duplicate, moveBlocks, remove, setColor, turnInto } from "./commands";
import { askBeforeDeleting, deleteQuestion } from "./delete-question";
import type { EditorHost } from "./host";

const text = (id: string, children: unknown[] = []) => ({ id, type: "paragraph", content: id, children });
const database = { id: "db", type: "database", props: { ref: "zakupy", from: "" } };
const page = { id: "pg", type: "page", props: { ref: "kuchnia" } };
function start(...blocks: unknown[]) {
  const ed = BlockNoteEditor.create({ schema, trailingBlock: false, initialContent: blocks as never }) as unknown as Editor;
  // Without a screen the editor gives no id to the empty block left after deleting everything
  ed.mount(document.createElement("div"));
  const tracker = refTracker(ed.document as DocBlock[]);
  const tree = (blocks = ed.document): string => blocks.map((b) => (b.children.length ? `${b.id}(${tree(b.children)})` : b.id)).join(" ");
  return { ed, tree, refs: () => tracker(ed.document as DocBlock[]) };
}

it("deletes several blocks with their nested ones, and Ctrl+Z puts every one in its place", () => {
  const { ed, tree, refs } = start(text("a"), database, text("b", [text("b1"), text("b2")]), text("c"), page);
  remove(ed, ["db", "b1", "b2", "pg"]);
  expect(tree()).toBe("a b c");
  expect(refs()).toEqual({ removed: ["zakupy", "kuchnia"], restored: [] });
  ed.undo();
  expect(tree()).toBe("a db b(b1 b2) c pg");
  expect(refs()).toEqual({ removed: [], restored: ["zakupy", "kuchnia"] });
  remove(ed, ["a", "db", "b", "c", "pg"]);
  expect(ed.document).toHaveLength(1);
});

it("a deleted database or subpage waits for an answer, ordinary blocks, moves and undo do not", () => {
  const { ed, tree } = start(text("a"), database, text("b", [page]));
  const ask = vi.fn();
  askBeforeDeleting(ed, ask, vi.fn());
  remove(ed, ["a"]);
  moveBlocks(ed, ["db"], "b", "after");
  expect([tree(), ask.mock.calls.length]).toEqual(["b(pg) db", 0]);

  remove(ed, ["b", "db"]);
  expect(tree()).toBe("b(pg) db");
  expect(ask).toHaveBeenCalledWith({ blocks: 3, databases: ["zakupy"], pages: ["kuchnia"] }, expect.any(Function));
  ask.mock.calls[0][1]();
  expect(tree().split(" ")).not.toContain("db");
  // Undo joins changes made at once, so the move comes back too
  ed.undo();
  expect(tree()).toBe("a db b(pg)");
  ed.redo();
  expect([tree().split(" ").includes("db"), ask.mock.calls.length]).toEqual([false, 1]);
});

it("typing over, deleting or cutting a text selection with a database inside asks too, and a stale answer does nothing", () => {
  const { ed, tree } = start(text("a"), database, text("b"));
  const ask = vi.fn();
  askBeforeDeleting(ed, ask, vi.fn());
  ed.setSelection("a", "b");
  const view = ed.prosemirrorView;
  view.dispatch(view.state.tr.insertText("x"));
  expect([tree(), ask.mock.calls[0][0].databases]).toEqual(["a db b", ["zakupy"]]);
  ed.insertBlocks([text("new")] as never, "b", "after");
  ask.mock.calls[0][1]();
  expect(tree()).toBe("a db b new");
});

it("a database dropped from another editor is refused there and stays in its own without a question", async () => {
  const from = start(text("a"), database);
  const to = start(text("b"));
  const [ask, refused] = [vi.fn(), vi.fn()];
  askBeforeDeleting(from.ed, ask, refused);
  askBeforeDeleting(to.ed, ask, refused);
  const view = to.ed.prosemirrorView;
  const dropped = from.ed.prosemirrorState.doc.firstChild!.lastChild!.toJSON();
  view.dispatch(view.state.tr.insert(1, view.state.schema.nodeFromJSON(dropped)).setMeta("uiEvent", "drop"));
  remove(from.ed, ["db"]);
  expect([from.tree(), to.tree(), ask.mock.calls.length, refused.mock.calls.length]).toEqual(["a db", "b", 0, 1]);
  await new Promise((ok) => setTimeout(ok, 120));
  remove(from.ed, ["db"]);
  expect(ask).toHaveBeenCalledOnce();
});

it("the question names the database with its rows, and a cut says that pasting brings it back", () => {
  const names = { database: () => ({ title: "Lista zakupów", rows: 8 }), page: () => ({ title: "" }) };
  const one = { blocks: 1, databases: ["zakupy"], pages: [] };
  expect(deleteQuestion(one, names, false)).toEqual({ title: "Usunąć bazę „Lista zakupów”?", text: "8 wierszy trafi do Kosza na 30 dni, razem z treścią i zdjęciami.", confirm: "Usuń bazę" });
  expect(deleteQuestion(one, names, true).text).toContain("Po wklejeniu na tej stronie wróci.");
  expect(deleteQuestion({ blocks: 4, databases: ["zakupy"], pages: ["kuchnia"] }, names, false)).toMatchObject({ title: "Usunąć 4 bloki?", text: "Baza danych i podstrona trafią do Kosza na 30 dni, razem z treścią i zdjęciami." });
});

it("moves blocks with gaps together, and the database stays in the document all the time", () => {
  const { ed, tree, refs } = start(text("a"), database, text("b"), text("c", [text("c1")]), text("d"));
  const seen: string[][] = [];
  ed.onChange(() => void seen.push(refs().removed));
  moveBlocks(ed, ["c", "db"], "a", "before");
  expect(tree()).toBe("db c(c1) a b d");
  expect(seen.flat()).toEqual([]);
  moveBlocks(ed, ["a", "b"], "c1", "after");
  expect(tree()).toBe("db c(c1 a b) d");
});

it("duplicates below the last one, each database with its own data", () => {
  const { ed, tree } = start(text("a"), database, text("b"));
  const cloneDatabase = vi.fn(() => "kopia");
  const ids = duplicate(ed, { cloneDatabase } as unknown as EditorHost, ["a", "db"]);
  expect(tree()).toBe(`a db ${ids.join(" ")} b`);
  expect(cloneDatabase).toHaveBeenCalledWith("zakupy");
  expect(ed.getBlock(ids[1])!.props).toMatchObject({ ref: "kopia" });
});

it("changes the type and color of text only", () => {
  const { ed } = start(text("a"), database, text("b"));
  turnInto(ed, ["a", "db", "b"], "checkListItem");
  setColor(ed, ["a", "db", "b"], "backgroundColor", "green");
  expect(ed.document.map((b) => b.type)).toEqual(["checkListItem", "database", "checkListItem"]);
  expect(ed.getBlock("b")!.props).toMatchObject({ backgroundColor: "green" });
});
