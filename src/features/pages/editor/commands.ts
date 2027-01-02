import type { PartialBlock } from "@blocknote/core";

import type { Editor } from "./blocks";
import type { DatabaseView, EditorHost } from "./host";
import { isTextBlock, itemType } from "./menu";

type Block = NonNullable<ReturnType<Editor["getBlock"]>>;
type Partial = PartialBlock<Editor["schema"]["blockSchema"], Editor["schema"]["inlineContentSchema"], Editor["schema"]["styleSchema"]>;
const block = (type: string, props: Record<string, unknown> = {}, id?: string) => ({ ...(id && { id }), type, props }) as Partial;

// BlockNote keeps the state of a toggle list in localStorage and collapses it without an entry; here a new one starts
// open
export function openToggle(id: string, onlyNew = false) {
  try {
    if (!onlyNew || localStorage.getItem(`toggle-${id}`) === null) localStorage.setItem(`toggle-${id}`, "true");
  } catch {
    // No space or blocked site data: the list stays collapsed
  }
}

export const isEmptyText = (b: Block): boolean => isTextBlock(b.type) && !(b.content as string | unknown[] | undefined)?.length;

// The text and the nested blocks stay
export function turnInto(ed: Editor, ids: readonly string[], item: string) {
  ed.transact(() => {
    for (const id of textBlocks(ed, ids)) {
      const { type, props } = itemType(item);
      if (type === "toggleListItem") openToggle(id);
      ed.updateBlock(id, block(type, props));
    }
  });
}
export const setColor = (ed: Editor, ids: readonly string[], prop: "textColor" | "backgroundColor", color: string) =>
  ed.transact(() => textBlocks(ed, ids).forEach((id) => ed.updateBlock(id, { props: { [prop]: color } })));
// Only text has a type to change and a color
const textBlocks = (ed: Editor, ids: readonly string[]) => ids.filter((id) => isTextBlock(ed.getBlock(id)?.type ?? ""));

// An empty text block is converted, a non-empty one gets a new block below. Returns the id of the new block.
export async function insertItem(ed: Editor, host: EditorHost, at: string, item: string): Promise<string | null> {
  const [kind, view = "table"] = item.split(":");
  const { type, props } = itemType(kind);
  if (type === "page") {
    const ref = await host.createSubpage();
    if (!ref) return null;
    props.ref = ref;
  }
  if (type === "database") props.ref = host.createDatabase(view as DatabaseView);
  // The block may have disappeared while waiting for the server
  const anchor = ed.getBlock(at) ?? ed.document.at(-1)!;
  const isText = isTextBlock(type);
  const id = isEmptyText(anchor) ? anchor.id : crypto.randomUUID();
  ed.transact(() => {
    if (type === "toggleListItem") openToggle(id);
    if (id === anchor.id) ed.updateBlock(id, block(type, props));
    else ed.insertBlocks([block(type, props, id)], anchor, "after");
    if (isText) return ed.setTextCursorPosition(id, "start");
    // There is always a place to write below a block without text
    const next = ed.getNextBlock(id);
    if (next && isTextBlock(next.type)) ed.setTextCursorPosition(next, "start");
    else ed.setTextCursorPosition(ed.insertBlocks([block("paragraph")], id, "after")[0], "start");
  });
  if (type === "page") host.openPage(props.ref as string);
  return id;
}

// A copy with new ids; every database inside gets its own copy of the data
function copy(b: Block, host: EditorHost): Partial {
  const id = crypto.randomUUID();
  if (b.type === "toggleListItem") openToggle(id);
  const ref = b.type === "database" ? b.props.ref || b.props.from : "";
  return { ...b, id, ...(ref && { props: { ref: host.cloneDatabase(ref), from: "" } }), children: b.children.map((d) => copy(d, host)) } as Partial;
}
// Selected blocks in order, without the ones nested in another selected block: they go along with it
export function rootBlocks(ed: Editor, ids: readonly string[]): Block[] {
  const wanted = new Set(ids);
  const collect = (blocks: Block[]): Block[] => blocks.flatMap((b) => (wanted.has(b.id) ? [b] : collect(b.children)));
  return collect(ed.document);
}

// The copies stand below the last block; returns their ids
export function duplicate(ed: Editor, host: EditorHost, ids: readonly string[]): string[] {
  const blocks = rootBlocks(ed, ids);
  if (!blocks.length) return [];
  return ed.insertBlocks(blocks.map((b) => copy(b, host)), blocks.at(-1)!, "after").map((b) => b.id);
}

export function moveBlocks(ed: Editor, ids: readonly string[], at: string, side: "before" | "after") {
  const blocks = rootBlocks(ed, ids);
  // One step, so the databases and subpages inside never leave the document
  ed.transact(() => {
    ed.removeBlocks(blocks);
    ed.insertBlocks(blocks as Partial[], at, side);
  });
}

export const remove = (ed: Editor, ids: readonly string[]) => void ed.removeBlocks(rootBlocks(ed, ids));
