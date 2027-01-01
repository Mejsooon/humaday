"use client";

// Shared state of the page screen: database engines (also from row bodies), subpages and the stack of open rows.
// Engines live as long as the screen, so a database survives moving its block and closing the panel with an unsaved
// change.
import { createContext, startTransition, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { showLimit, type LimitKind } from "@/features/plan/limits";
import { createDatabaseStore, whenOnline, type DatabaseEngine, type DatabaseStore } from "./database-store";
import { cloneDatabase, createDatabase, createSubpage, moveDatabaseToPage, moveRowsToDatabase, openRowContent } from "./doc-actions";
import { createDocStore, type DocStore } from "./doc-store";
import { hasContent, type DocBlock } from "./doc-model";
import type { LoadedDatabase, LoadedPage, SubpageInfo } from "./load-page";
import { MOVE_FAILED, MOVE_UNSAVED, SAVE_ERROR, TOO_MANY_ROWS } from "./messages";
import { DATABASE_FAILED, PAGE_EVENT, type PageEventDetail } from "./page-event";
import { newView, rowsLabel, type ViewLayout } from "./page-model";
import type { MissingColumn } from "./schemas";

// `focusName`: a new row, the cursor goes straight to the name
export type OpenRow = { databaseId: string; rowId: string; focusName?: boolean };
// Where the document is: rowId null = the page content
export type Place = { rowId: string | null };

// The move dialog: where to put a database or rows. `missing`: the target was chosen, but it has no such columns.
export type MoveRequest =
  | { kind: "database"; id: string }
  | { kind: "rows"; from: string; ids: string[]; to?: { id: string; title: string }; missing?: MissingColumn[] };

type PageContextValue = {
  pageId: string;
  today: string;
  doc: DocStore;
  // undefined = no such database (deleted or from another page)
  engine(id: string): DatabaseEngine | undefined;
  newDatabase(place: Place, layout: ViewLayout): string;
  copyDatabase(place: Place, from: string): string;
  // A copy still being created: it has no rows of its own, so there is nothing to show
  copying(id: string): boolean;
  // Changes a block without the editor, which is no longer on screen (an image uploaded after the panel closed)
  patchBlock(place: Place, blockId: string, props: Record<string, unknown>): void;
  newSubpage(place: Place): Promise<string | null>;
  subpage(id: string): SubpageInfo | null;
  // Loads the databases of a row body; returns their ids and the row's own subpages. null = an error (the message was
  // already shown).
  loadRow(rowId: string): Promise<{ databases: string[]; pages: string[] } | null>;
  // Saves everything waiting on this screen: before copying the page and moving it to the trash
  saveAll(): Promise<void>;
  moveRequest: MoveRequest | null;
  askMove(request: MoveRequest | null): void;
  // In the content of the page, not of a row
  isOnPage(id: string): boolean;
  // false = not moved (the message was already shown)
  moveDatabase(id: string, page: { id: string; title: string }): Promise<boolean>;
  // Asks (moveRequest) when the target has no columns for some data
  moveRows(from: string, to: { id: string; title: string }, ids: string[], choice?: { add: boolean; missing: MissingColumn[] }): Promise<boolean>;
  // A stack: the last one is on top, the earlier ones are the way back
  panel: OpenRow[];
  // A row of a database on the page replaces the stack, one from a database inside a row goes on top
  openRow(row: OpenRow): void;
  // Entry from an address: from a row on the page to a row of a database in its body
  openPath(rows: OpenRow[]): Promise<void>;
  // Replaces the top of the stack: previous, next, parent, child
  replaceRow(row: OpenRow): void;
  back(): void;
  closePanel(): void;
  // Ids of the visible rows of a database in order, with open children: the database view reports them and the panel
  // reads them
  order(databaseId: string): readonly string[];
  reportOrder(databaseId: string, ids: readonly string[]): void;
};
const PageContext = createContext<PageContextValue | null>(null);
export function usePageContext(): PageContextValue {
  const value = useContext(PageContext);
  if (!value) throw new Error("usePageContext poza ekranem strony");
  return value;
}

const showError = (failure: { message: string; limit?: LimitKind } | null) => {
  if (!failure?.limit || !showLimit({ ok: false, limit: failure.limit })) toast.error(failure?.message ?? SAVE_ERROR, { id: "page-error" });
};

export function PageProvider({ data, children }: { data: LoadedPage; children: ReactNode }) {
  const router = useRouter();
  const refresh = useEffectEvent(() => startTransition(() => router.refresh()));
  const [subpages, setSubpages] = useState(() => new Map(data.subpages.map((s) => [s.id, s])));
  const [panel, setPanel] = useState<OpenRow[]>([]);
  const [moveRequest, setMoveRequest] = useState<MoveRequest | null>(null);
  const [orders, setOrders] = useState<ReadonlyMap<string, readonly string[]>>(new Map());

  const [registry] = useState(() => {
    const engines = new Map<string, DatabaseEngine>();
    // Database from a row body → row id: after server changes it is read through that row
    const parentRows = new Map<string, string>();
    const creating = new Set<Promise<unknown>>();
    const copies = new Set<string>();
    // The version of the engine set: a change refreshes the blocks waiting for engines
    let version = 0;
    const listeners = new Set<() => void>();
    return {
      engines,
      rows: parentRows,
      creating,
      copies,
      bump() {
        version += 1;
        listeners.forEach((f) => f());
      },
      getVersion: () => version,
      subscribe(f: () => void) {
        listeners.add(f);
        return () => void listeners.delete(f);
      },
    };
  });
  const engineVersion = useSyncExternalStore(registry.subscribe, registry.getVersion, registry.getVersion);

  const [stable] = useState(() => {
    const { engines, rows, creating, copies } = registry;
    const doc = createDocStore(data, () => Promise.allSettled([...creating]));

    function add(db: LoadedDatabase, rowId: string | null, ready?: Promise<boolean>) {
      if (rowId) rows.set(db.id, rowId);
      // Read each time: a database can move from a row to the page
      const reload = () => {
        const holder = rows.get(db.id);
        if (holder) void loadRow(holder);
        else refreshPage();
      };
      engines.set(db.id, createDatabaseStore(db, data.today, reload, ready));
    }
    // Set after the render, because the router lives in the component
    let refreshPage = () => {};
    for (const db of data.databases) add(db, null);

    async function loadRow(rowId: string) {
      // The row is still being created: there is nothing to read yet
      await Promise.allSettled([...creating, ...[...engines.values()].map((s) => s.idle())]);
      const result = await openRowContent(rowId).catch(() => ({ ok: false as const, message: "Nie udało się wczytać treści wiersza." }));
      if (!result.ok) {
        showError(result);
        return null;
      }
      for (const db of result.databases) {
        const existing = engines.get(db.id);
        if (existing) existing.adopt(db);
        else add(db, rowId);
      }
      registry.bump();
      return { databases: result.databases.map((d) => d.id), pages: result.pages };
    }

    // A new row that receives a database or subpage must be saved before them
    const rowsSaved = () => Promise.allSettled([...engines.values()].map((s) => s.idle()));
    // `db`: an empty database to show at once; a copy (the id alone) waits for server data
    function create(db: LoadedDatabase | string, place: Place, action: () => Promise<{ ok: true } | { ok: false; message: string; limit?: LimitKind }>) {
      const id = typeof db === "string" ? db : db.id;
      const ready = Promise.allSettled([...creating, ...(place.rowId ? [rowsSaved()] : [])])
        .then(action)
        .catch(() => null)
        .then((result) => {
          creating.delete(ready);
          if (result?.ok) return true;
          engines.delete(id);
          copies.delete(id);
          registry.bump();
          window.dispatchEvent(new CustomEvent(DATABASE_FAILED, { detail: id }));
          showError(result);
          return false;
        });
      creating.add(ready);
      if (typeof db === "string") copies.add(id);
      else add(db, place.rowId, ready);
      registry.bump();
      return ready;
    }

    // This database and the loaded ones inside its rows, at every level
    function databasesIn(rowIds: Iterable<string>): string[] {
      const wanted = new Set(rowIds);
      const inside = [...rows].filter(([id, rowId]) => wanted.has(rowId) && engines.has(id)).map(([id]) => id);
      return inside.flatMap((id) => [id, ...databasesIn(engines.get(id)!.get().rows.map((r) => r.id))]);
    }
    const withNested = (id: string) => [id, ...databasesIn(engines.get(id)?.get().rows.map((r) => r.id) ?? [])];
    async function saved(ids: string[]): Promise<boolean> {
      await Promise.allSettled([...creating]);
      const concerned = ids.flatMap((id) => engines.get(id) ?? []);
      for (const s of concerned) s.actions.flushBody();
      await Promise.all(concerned.map((s) => s.idle()));
      return !concerned.some((s) => s.unsaved());
    }
    // They are on another page now
    function forget(ids: string[]) {
      for (const id of ids) {
        void engines.get(id)?.leave();
        engines.delete(id);
        rows.delete(id);
      }
      registry.bump();
    }
    // One at a time; without an answer, or with only a general error, it is unknown whether it moved, so fresh data decides
    let moving = false;
    async function moveOnce(action: () => Promise<{ ok: boolean; message?: string; limit?: LimitKind } | null>): Promise<boolean> {
      if (moving) return false;
      moving = true;
      const result = await action().catch(() => null);
      moving = false;
      if (result?.ok) return true;
      if (!result || result.message === MOVE_FAILED)
        void whenOnline().then(() => {
          refreshPage();
          for (const rowId of new Set(rows.values())) void loadRow(rowId);
        });
      // An empty message: the dialog asks about columns
      if (result?.message !== "") showError({ message: MOVE_FAILED, ...result });
      return false;
    }

    return {
      doc,
      moveDatabase: (id: string, pageId: string) =>
        moveOnce(async () => {
          const moved = withNested(id);
          const rowId = rows.get(id) ?? null;
          const toThisPage = pageId === data.page.id;
          if (!(await saved(moved))) return { ok: false, message: MOVE_UNSAVED };
          const holder = [...engines.values()].find((s) => s.get().rows.some((r) => r.id === rowId));
          const detach = async (targetVersion?: number) => {
            const send = (version: number) => moveDatabaseToPage(id, pageId, version, targetVersion);
            return rowId ? ((await holder?.detach(rowId, id, send)) ?? null) : doc.detach(id, send);
          };
          // Its own page gets the block too, next to what is being typed there
          const result = rowId && toThisPage ? await doc.attach(detach) : await detach();
          if (!result?.ok) return result;
          if (toThisPage) {
            rows.delete(id);
            registry.bump();
            refreshPage();
          } else forget(moved);
          return result;
        }),
      moveRows: (from: string, to: string, ids: string[], choice: { add: boolean; missing: MissingColumn[] } | undefined, onMissing: (missing: MissingColumn[]) => void) =>
        moveOnce(async () => {
          const source = engines.get(from);
          const target = engines.get(to);
          const children = source?.get().rows.filter((r) => r.parentId && ids.includes(r.parentId)) ?? [];
          const all = [...new Set([...ids, ...children.map((r) => r.id)])];
          const nested = databasesIn(all);
          if (!(await saved([from, to, ...nested]))) return { ok: false, message: MOVE_UNSAVED };
          target?.expectRows(all);
          const result = await moveRowsToDatabase(from, to, ids, choice);
          if (!result.ok) {
            if (result.missing) onMissing(result.missing);
            return result;
          }
          source?.dropRows(all);
          if (!target) forget(nested);
          else if (rows.has(to)) void loadRow(rows.get(to)!);
          return result;
        }),
      refresh: () => refreshPage(),
      setRefresh(f: () => void) {
        refreshPage = f;
      },
      loadRow,
      newDatabase(place: Place, layout: ViewLayout): string {
        const id = crypto.randomUUID();
        const fieldId = crypto.randomUUID();
        const fields = [{ id: fieldId, name: "Nazwa", type: "text" as const, config: {}, position: 0, isTitle: true }];
        const view = newView(layout);
        const settings = { version: 2 as const, views: [view], active_view_id: view.id, column_widths: {} };
        void create({ id, title: "", fresh: true, settings, fields, rows: [] }, place, () => createDatabase({ id, pageId: data.page.id, rowId: place.rowId, fieldId, settings }));
        return id;
      },
      copyDatabase(place: Place, from: string): string {
        const id = crypto.randomUUID();
        const ready = create(id, place, async () => {
          engines.get(from)?.actions.flushBody();
          await engines.get(from)?.idle();
          return cloneDatabase({ from, id, pageId: data.page.id, rowId: place.rowId });
        });
        void ready.then((ok) => {
          if (!ok) return;
          if (place.rowId) void loadRow(place.rowId);
          else refreshPage();
        });
        return id;
      },
      patchBlock({ rowId }: Place, blockId: string, props: Record<string, unknown>) {
        const update = (b: DocBlock): DocBlock => ({ ...b, ...(b.id === blockId && { props: { ...b.props, ...props } }), ...(b.children && { children: b.children.map(update) }) });
        if (!rowId) return doc.setDoc(doc.get().doc.map(update));
        for (const s of engines.values()) {
          const row = s.get().rows.find((r) => r.id === rowId);
          if (row) s.actions.setBody(rowId, row.body.map(update));
        }
      },
      rowsSaved,
    };
  });
  useLayoutEffect(() => {
    stable.setRefresh(() => refresh());
  }, [stable]);

  const [source, setSource] = useState(data);
  if (source !== data) {
    setSource(data);
    setSubpages(new Map([...subpages, ...data.subpages.map((s) => [s.id, s] as const)].filter(([id]) => data.subpages.some((s) => s.id === id) || subpages.get(id)?.title === "")));
  }
  useLayoutEffect(() => {
    if (data.databases.length || registry.engines.size) {
      let added = false;
      for (const db of data.databases) {
        const existing = registry.engines.get(db.id);
        if (existing) existing.adopt(db);
        else {
          registry.engines.set(db.id, createDatabaseStore(db, data.today, stable.refresh));
          added = true;
        }
      }
      if (added) registry.bump();
    }
    stable.doc.adopt(data);
  }, [data, registry, stable]);

  // The name and icon of a subpage changed on its own screen
  useEffect(() => {
    const onPageEvent = (e: Event) => {
      const { id, ...patch } = (e as CustomEvent<PageEventDetail>).detail;
      setSubpages((s) => (s.has(id) ? new Map(s).set(id, { ...s.get(id)!, ...patch }) : s));
    };
    window.addEventListener(PAGE_EVENT, onPageEvent);
    return () => window.removeEventListener(PAGE_EVENT, onPageEvent);
  }, []);

  // Hiding the tab, closing it and leaving the page (also into <Activity>) save the last characters
  const onLeave = useEffectEvent(() => {
    const saves = [stable.doc.leave(), ...[...registry.engines.values()].map((s) => s.leave())];
    // Other screens (Calendar, the sidebar, ⌘K) should fetch new data
    void Promise.all(saves).then((results) => results.some(Boolean) && refresh());
  });
  useEffect(() => {
    const flushAll = () => {
      stable.doc.flush();
      registry.engines.forEach((s) => s.actions.flushBody());
    };
    const onHidden = () => document.visibilityState === "hidden" && flushAll();
    // Closing the tab with something unsaved: the save starts at once, and the browser asks whether to leave
    const onClosing = (e: BeforeUnloadEvent) => {
      if (!stable.doc.unsaved() && ![...registry.engines.values()].some((s) => s.unsaved())) return;
      flushAll();
      e.preventDefault();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", flushAll);
    window.addEventListener("beforeunload", onClosing);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", flushAll);
      window.removeEventListener("beforeunload", onClosing);
      onLeave();
    };
  }, [registry, stable]);
  useLayoutEffect(
    () => () => {
      setPanel([]);
      setMoveRequest(null);
    },
    [],
  );

  const pageId = data.page.id;
  const value = useMemo(
    (): PageContextValue => ({
      pageId,
      today: data.today,
      doc: stable.doc,
      // `engineVersion` in the dependencies: a new function after every registry change, so that blocks ask for the
      // database again
      engine: (id) => (engineVersion >= 0 ? registry.engines.get(id) : undefined),
      newDatabase: stable.newDatabase,
      copyDatabase: stable.copyDatabase,
      copying: (id) => engineVersion >= 0 && registry.copies.has(id) && !registry.engines.has(id),
      patchBlock: stable.patchBlock,
      async newSubpage({ rowId }) {
        if (rowId) await stable.rowsSaved();
        const result = await createSubpage(pageId, rowId).catch(() => null);
        if (!result?.ok) {
          showError(result);
          return null;
        }
        setSubpages((s) => new Map(s).set(result.id, { id: result.id, title: "", icon: "", color: "#71717a" }));
        return result.id;
      },
      subpage: (id) => subpages.get(id) ?? null,
      loadRow: stable.loadRow,
      async saveAll() {
        stable.doc.flush();
        for (const s of registry.engines.values()) s.actions.flushBody();
        await Promise.all([stable.doc.idle(), ...[...registry.engines.values()].map((s) => s.idle())]);
      },
      moveRequest,
      askMove: setMoveRequest,
      isOnPage: (id) => !registry.rows.has(id),
      async moveDatabase(id, target) {
        // Its rows cannot be edited while it moves
        setPanel((stack) => cutStack(stack, (r) => r.databaseId === id));
        if (!(await stable.moveDatabase(id, target.id))) return false;
        toast(`Przeniesiono bazę na stronę „${target.title || "Nowa strona"}”`);
        return true;
      },
      async moveRows(from, to, ids, choice) {
        if (ids.length > 500) {
          toast.error(TOO_MANY_ROWS, { id: "pages-error" });
          return false;
        }
        const parentOf = new Map(registry.engines.get(from)?.get().rows.map((r) => [r.id, r.parentId]));
        setPanel((stack) => cutStack(stack, (r) => r.databaseId === from && (ids.includes(r.rowId) || ids.includes(parentOf.get(r.rowId) ?? ""))));
        const moved = await stable.moveRows(from, to.id, ids, choice, (missing) => setMoveRequest({ kind: "rows", from, ids, to, missing }));
        if (moved) toast(`Przeniesiono ${rowsLabel(ids.length)} do bazy „${to.title || "Baza danych"}”`);
        return moved;
      },
      panel,
      openRow: (row) => setPanel((stack) => (registry.rows.get(row.databaseId) === stack.at(-1)?.rowId && stack.length ? [...stack, row] : [row])),
      async openPath(rows) {
        for (const r of rows.slice(0, -1)) if (!(await stable.loadRow(r.rowId))) return;
        setPanel(rows);
      },
      replaceRow: (row) => setPanel((stack) => [...stack.slice(0, -1), row]),
      back: () => setPanel((stack) => stack.slice(0, -1)),
      closePanel: () => setPanel([]),
      order: (id) => orders.get(id) ?? [],
      reportOrder: (id, ids) => setOrders((current) => (current.get(id)?.join() === ids.join() ? current : new Map(current).set(id, ids))),
    }),
    [pageId, data.today, stable, registry, subpages, moveRequest, panel, orders, engineVersion],
  );
  return <PageContext value={value}>{children}</PageContext>;
}

function cutStack(stack: OpenRow[], isMoved: (row: OpenRow) => boolean): OpenRow[] {
  const at = stack.findIndex(isMoved);
  return at < 0 ? stack : stack.slice(0, at);
}

const noop = () => () => {};
export function useDatabase(id: string): DatabaseStore | null {
  const engine = usePageContext().engine(id);
  return useSyncExternalStore(engine?.subscribe ?? noop, () => engine?.get() ?? null, () => engine?.get() ?? null);
}
export function useDoc() {
  const { doc } = usePageContext();
  return useSyncExternalStore(doc.subscribe, doc.get, doc.get);
}
// The previous rows as long as they differ only in their bodies: typing in the panel then does not redraw the table
export function useStableRows(store: DatabaseStore): DatabaseStore {
  const [rows, setRows] = useState(store.rows);
  const onlyBodyChanged =
    rows.length === store.rows.length &&
    rows.every((r, i) => {
      const n = store.rows[i];
      return r === n || (r.id === n.id && r.values === n.values && r.position === n.position && r.parentId === n.parentId && r.icon === n.icon && hasContent(r.body) === hasContent(n.body));
    });
  if (rows !== store.rows && !onlyBodyChanged) setRows(store.rows);
  return useMemo(() => ({ ...store, rows }), [store, rows]);
}
