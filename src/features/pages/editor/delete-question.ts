// Deleting a database or a subpage from the document asks first, whichever way it goes: the block menu, a key, cutting
// or typing over a selection. Ordinary blocks come back with Ctrl+Z, so they go without a question.
import { blocksLabel } from "../blocks-label";
import { rowsForm, rowsLabel } from "../rows-label";
import type { Editor } from "./blocks";

export type Removed = { blocks: number; databases: string[]; pages: string[] };

type Doc = Editor["prosemirrorState"]["doc"];
function blocksIn(doc: Doc) {
  const ids = new Set<string>();
  const refs = { database: new Set<string>(), page: new Set<string>() };
  doc.descendants(({ type, attrs }) => {
    if (type.name === "blockContainer" && attrs.id) ids.add(attrs.id);
    else if ((type.name === "database" || type.name === "page") && attrs.ref) refs[type.name].add(attrs.ref);
    return !type.isTextblock;
  });
  return { ids, ...refs };
}
const missing = (before: Set<string>, after: Set<string>) => [...before].filter((x) => !after.has(x));

// null = nothing to ask about; a moved block is still in the document
function removedRefs(before: Doc, after: Doc): Removed | null {
  const old = blocksIn(before);
  if (!old.database.size && !old.page.size) return null;
  const now = blocksIn(after);
  const databases = missing(old.database, now.database);
  const pages = missing(old.page, now.page);
  return databases.length || pages.length ? { blocks: Math.max(missing(old.ids, now.ids).length, databases.length + pages.length), databases, pages } : null;
}

// After a drop BlockNote removes the dragged blocks from the editor they came from, in a timer of 0 ms
let dropRefused = false;

// Holds such a change back; `remove` applies it. Undo and redo repeat what the person already decided, and changes
// outside the undo history come from the app itself. Not `getChanges`: it throws for new blocks that have no id yet.
// A database or a subpage dropped from another editor (the page and an open row) is refused and `onRefused` says so: the
// drop would copy it here before the other editor asks about deleting it.
export function askBeforeDeleting(editor: Editor, ask: (removed: Removed, remove: () => void) => void, onRefused: () => void) {
  let confirmed: unknown = null;
  return editor.onBeforeChange(({ tr }) => {
    if (tr.getMeta("uiEvent") === "drop" && removedRefs(tr.doc, tr.before)) {
      dropRefused = true;
      setTimeout(() => (dropRefused = false), 100);
      onRefused();
      return false;
    }
    if (tr === confirmed || !tr.docChanged || tr.getMeta("addToHistory") === false || tr.getMeta("history$")) return;
    const removed = removedRefs(tr.before, tr.doc);
    if (!removed) return;
    if (dropRefused) return false;
    ask(removed, () => {
      // The document changed under the question: this step no longer fits it
      if (!tr.before.eq(editor.prosemirrorState.doc)) return;
      confirmed = tr;
      editor.prosemirrorView.dispatch(tr);
    });
    return false;
  });
}

type Names = { database(id: string): { title: string; rows: number } | null; page(id: string): { title: string } | null };
export function deleteQuestion({ blocks, databases, pages }: Removed, names: Names, cut: boolean) {
  const back = cut ? " Po wklejeniu na tej stronie wróci." : "";
  if (blocks > 1) {
    const database = databases.length > 1 ? "bazy danych" : databases.length ? "baza danych" : "";
    const page = pages.length > 1 ? "podstrony" : pages.length ? "podstrona" : "";
    const one = databases.length + pages.length === 1;
    const list = [database, page].filter(Boolean).join(" i ");
    return {
      title: `Usunąć ${blocksLabel(blocks)}?`,
      text: `${list[0].toUpperCase()}${list.slice(1)} ${one ? "trafi" : "trafią"} do Kosza na 30 dni, razem z treścią i zdjęciami.${one ? back : back.replace("wróci", "wrócą")}`,
      confirm: "Usuń bloki",
    };
  }
  if (databases.length) {
    const { title = "", rows = 0 } = names.database(databases[0]) ?? {};
    const text = rows ? `${rowsLabel(rows)} ${rowsForm(rows) === "few" ? "trafią" : "trafi"} do Kosza na 30 dni, razem z treścią i zdjęciami.` : "Trafi do Kosza na 30 dni.";
    return { title: title ? `Usunąć bazę „${title}”?` : "Usunąć bazę danych?", text: text + back, confirm: "Usuń bazę" };
  }
  return { title: `Usunąć podstronę „${names.page(pages[0])?.title || "Nowa strona"}”?`, text: `Trafi do Kosza na 30 dni, razem z treścią i zdjęciami. Daty z tej strony znikną z Kalendarza.${back}`, confirm: "Usuń podstronę" };
}
