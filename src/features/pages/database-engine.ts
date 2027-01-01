// State of one database, for the web and the phone app. Every change shows at once and saves run in order. The screen shows what the database confirmed (`base`) with the queued changes (`changes`) on top:
// a failed save removes only its own change, and new server data does not lose unsaved ones.
import type * as pageActions from "./actions";
import type * as docActions from "./doc-actions";
import { docWithout, refTracker, stamp, type DocBlock } from "./doc-model";
import type { LoadedDatabase } from "./load-page";
import type { RowMove } from "./row-move";
import { MOVE_UNSAVED, SAVE_ERROR, TOO_MANY_OPTIONS, TOO_MANY_ROWS } from "./messages";
import {
  applySettings,
  byPosition,
  childrenOf,
  endSeason,
  fieldFromDraft,
  mapViews,
  MAX_OPTIONS,
  MAX_WIDTH,
  MIN_WIDTH,
  movedOrder,
  newRowValues,
  nextEpisode,
  optionColor,
  planColumnChange,
  readSettings,
  rowsLabel,
  rowTitle,
  settingsAfterChange,
  storedSettings,
  titleField,
  topRows,
  type CellValue,
  type ColumnDraft,
  type FieldOption,
  type ImportPlan,
  type PageField,
  type PageRow,
  type StoredSettings,
  type TableSettings,
} from "./page-model";

export type DatabaseServer = Pick<
  typeof pageActions,
  | "addColumn"
  | "addOption"
  | "copyRows"
  | "deleteColumn"
  | "deletePageRows"
  | "importRows"
  | "insertRow"
  | "movePageRows"
  | "reorderFields"
  | "saveColumn"
  | "saveRowBody"
  | "saveTableSettings"
  | "setRowValues"
> &
  Pick<typeof docActions, "fillDatabase" | "setDatabase" | "setRowIcon">;
export type DatabaseHost = {
  // A call without an answer from the server has to throw
  server: DatabaseServer;
  // limit: opens the plan limit dialog, false when the failure was not about a limit
  notices: { show(message: string): void; error(message: string): void; limit?(result: { ok: boolean } | null): boolean };
  // Fetches data from the server
  refresh(): void;
  whenOnline(): Promise<unknown>;
  // A body that lost to another device gives way to the saved one. Otherwise it stays as a draft until a reload.
  dropsLostBodies?: boolean;
};

type State = Pick<LoadedDatabase, "title" | "fresh"> & { fields: PageField[]; rows: PageRow[]; settings: TableSettings };

export type DatabaseStart = { title: string; settings: StoredSettings; fields: PageField[]; rows: { id: string; parentId: string | null; position: number; values: Record<string, CellValue> }[]; toast?: string };

// What the server takes: the values of a row in the order of the columns
export function fillInput({ title, settings, fields, rows }: Omit<DatabaseStart, "toast">) {
  const columns = fields.map((f) => f.id);
  return { title, settings, fields, columns, rows: rows.map(({ id, parentId, position, values }) => ({ id, parentId, position, cells: columns.map((c) => values[c] ?? null) })) };
}

// Functions returning Promise<boolean>: true = saved, false = not (the message was already shown). There is no need to
// wait for them.
export type DatabaseStore = State & {
  id: string;
  // `fields` are in order and include hidden ones; `rows` are live rows and children in order
  today: string;

  setDatabase(patch: Partial<Pick<State, "title" | "fresh">>): Promise<boolean>;
  // Only for a database without rows
  start(input: DatabaseStart): Promise<boolean>;
  // One cell; null clears it. Pass text from a field through parseCell first.
  setCell(rowId: string, fieldId: string, value: CellValue): Promise<boolean>;
  setCells(ids: string[], fieldId: string, value: CellValue): Promise<boolean>;
  createOption(fieldId: string, label: string, rowIds: string[]): Promise<boolean>;
  setIcon(rowId: string, icon: string): Promise<boolean>;
  // A new row or child at the end. The name may be empty; `values` win over the defaults. The id works at once. saved =
  // false after a failed save: the row is gone, so the field can give the typed name back
  addRow(row?: { name?: string; parentId?: string | null; values?: Record<string, CellValue> }): { id: string; saved: Promise<boolean> };
  deleteRows(ids: string[]): Promise<boolean>;
  duplicate(ids: string[]): Promise<boolean>;
  // Takes a ready plan (planMove)
  moveRows(move: RowMove): Promise<boolean>;
  // Check draftErrors first. `message`: why a column the person did not ask for was added
  addField(draft: ColumnDraft, message?: string): Promise<boolean>;
  // Saves the column popover together with a change of type and values; check draftErrors first
  saveField(id: string, draft: ColumnDraft): Promise<boolean>;
  // The name column cannot be deleted
  deleteField(id: string): Promise<boolean>;
  // Moves a column to place `to` among the visible ones (0 = first)
  moveField(id: string, to: number): Promise<boolean>;
  // Width in px (72–640); null = default
  setWidth(id: string, px: number | null): void;
  // Filters, sorting, hidden columns, layout and views (see applySettings, addView… in page-model). The save
  // comes a moment after the last change, so it can be called on every character.
  setSettings(patch: Partial<TableSettings>): void;
  // The whole body of a row; saved 600 ms after the last change
  setBody(rowId: string, doc: DocBlock[]): void;
  // Saves the body now: when the panel closes or the row changes. Hiding the tab and leaving the page call it on their
  // own.
  flushBody(): void;
  // Takes a plan computed once, on click (importPlan)
  importRows(plan: ImportPlan): Promise<boolean>;
  episode(rowId: string, which: "next" | "season"): Promise<boolean>;
};
type Actions = Omit<DatabaseStore, keyof State | "today" | "id">;

type Result = { ok: true } | { ok: false; message: string; code?: string };
type Change = (s: State) => State;
const BODY_DELAY = 600;
const SETTINGS_DELAY = 400;
// Server data may have left the database just before our save and arrived after it, so changes confirmed a moment ago
// are applied once more
const FRESH_MS = 5000;

const inOrder = (fields: PageField[]) => [...fields].sort((a, b) => a.position - b.position);
const withValues = (r: PageRow, values: Record<string, CellValue | undefined>): PageRow => {
  const next = { ...r.values };
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return { ...r, values: next };
};
// Changes are sometimes applied twice (to data that already has them), so each one has to tolerate that
const setValues =
  (values: Record<string, Record<string, CellValue | undefined>>): Change =>
  (s) => ({ ...s, rows: s.rows.map((r) => (values[r.id] ? withValues(r, values[r.id]) : r)) });
// New rows at the given places; the old ones from there on shift the same way as in insert_page_rows
const insert =
  (added: PageRow[], shift = false): Change =>
  (s) => {
    const present = new Set(s.rows.map((r) => r.id));
    const missing = added.filter((r) => !present.has(r.id));
    if (!missing.length) return s;
    const slots = shift ? added.map((r) => r.position).sort((a, b) => a - b).map((p, i) => p - i) : [];
    const shifted = slots.length ? s.rows.map((r) => ({ ...r, position: r.position + slots.filter((m) => m <= r.position).length })) : s.rows;
    return { ...s, rows: [...shifted, ...missing].sort(byPosition) };
  };
const removeRows =
  (ids: Iterable<string>): Change =>
  (s) => {
    const removedIds = new Set(ids);
    return { ...s, rows: s.rows.filter((r) => !removedIds.has(r.id) && !(r.parentId && removedIds.has(r.parentId))) };
  };
type Places = Pick<RowMove, "positions" | "parents" | "values">;
const placeRows =
  ({ positions, parents, values }: Places): Change =>
  (s) => ({
    ...s,
    rows: setValues(values)(s)
      .rows.map((r) => (r.id in positions || r.id in parents ? { ...r, position: positions[r.id] ?? r.position, parentId: r.id in parents ? parents[r.id] : r.parentId } : r))
      .sort(byPosition),
  });
// Same as delete_field: the column leaves the table, the rows and the current settings
const withoutColumn =
  (id: string): Change =>
  (s) => ({
    ...s,
    fields: s.fields.filter((f) => f.id !== id),
    rows: s.rows.map((r) => (id in r.values ? withValues(r, { [id]: null }) : r)),
    settings: mapViews(s.settings, (v) => ({
      ...v,
      sort: v.sort.filter((k) => k.field_id !== id),
      filters: v.filters.filter((c) => c.field_id !== id),
      hidden_field_ids: v.hidden_field_ids.filter((x) => x !== id),
      group_by: v.group_by === id ? null : v.group_by,
      date_field: v.date_field === id ? null : v.date_field,
      grouping: v.grouping?.field_id === id ? null : v.grouping,
    })),
  });
function fromData(data: LoadedDatabase): State {
  const fields = inOrder(data.fields);
  return { title: data.title, fresh: data.fresh, fields, rows: [...data.rows].sort(byPosition), settings: readSettings(data.settings, fields) };
}

// The import without its assigned ids: the same file added again gets the same fingerprint
function importFingerprint(plan: ImportPlan): string {
  const assigned = [...plan.rows, ...plan.newFields, ...plan.newFields.flatMap((f) => f.config.options ?? []), ...Object.values(plan.newOptions).flat()];
  const numbers = new Map(assigned.map((x, i) => [x.id, i]));
  return JSON.stringify(plan).replace(/[0-9a-f-]{36}/g, (id) => (numbers.has(id) ? `#${numbers.get(id)}` : id));
}

// State and saves only, without React. `ready`: a database still being created
// saves changes once it exists (false = it was not created).
export function createDatabaseEngine(data: LoadedDatabase, today: string, { server, notices, refresh, whenOnline, dropsLostBodies }: DatabaseHost, ready: Promise<boolean> = Promise.resolve(true)) {
  const blockId = data.id;

  let source = data;
  let base = fromData(data);
  let changes: Change[] = [];
  let confirmed: { at: number; change: Change }[] = [];
  let state: State = base;
  const listeners = new Set<() => void>();

  let queue: Promise<unknown> = ready;
  let queuedCount = 0;
  let bodyLimitShown = false;
  // Something was saved that other screens do not know about: they refresh after leaving. `urgent` = at once (page
  // name, mismatch with the database).
  let dirty = false;
  let urgent = false;
  let offline = false;
  let waitingForNetwork = false;

  // Bodies not sent yet, and the version that lost to another tab: later saves must lose too until a refresh
  const drafts = new Map<string, DocBlock[]>();
  let sending: { id: string; blocks: DocBlock[] }[] = [];
  const trackers = new Map<string, ReturnType<typeof refTracker>>();
  const staleVersions = new Map<string, number>();
  // Sent without a response, so possibly saved. A body is sent again before the next one (the database recognizes the
  // same content), and a row or import added again gets the same ids. Fresh server data shows what really happened, so
  // added rows and imports are then forgotten.
  const uncertainBodies = new Map<string, { blocks: DocBlock[]; version: number }>();
  const uncertainRows = new Map<string, string>();
  let uncertainImport: { fingerprint: string; plan: ImportPlan } | null = null;
  // The row a database is being moved out of: a save now would write its block back
  let heldRow: string | null = null;
  // Rows now in another database: server data from just before the move must not bring them back
  const movedOut = new Set<string>();
  let bodyTimer: ReturnType<typeof setTimeout> | undefined;
  let settingsDraft: StoredSettings | null = null;
  let settingsTimer: ReturnType<typeof setTimeout> | undefined;

  function recompute() {
    let s = changes.reduce((a, change) => change(a), base);
    if (settingsDraft) s = applyStored(settingsDraft)(s);
    if (drafts.size) s = { ...s, rows: s.rows.map((r) => (drafts.has(r.id) ? { ...r, body: drafts.get(r.id)! } : r)) };
    state = s;
    listeners.forEach((f) => f());
  }

  function confirm(change: Change) {
    base = change(base);
    confirmed = [...confirmed.filter((p) => p.at > Date.now() - FRESH_MS), { at: Date.now(), change }];
    dirty = true;
  }
  function refreshData() {
    dirty = urgent = false;
    if (!offline) refresh();
    else if (!waitingForNetwork) {
      waitingForNetwork = true;
      void whenOnline().then(() => {
        waitingForNetwork = false;
        refresh();
      });
    }
  }

  function run<W extends Result>(o: {
    // A row body: its plan limit dialog opens once
    body?: boolean;
    change: Change;
    action: () => Promise<W>;
    // Only about what the screen does not show
    message?: string;
    // Replaces `change` after a successful save
    onSaved?: (result: W & { ok: true }) => Change;
    onFailed?: (result: { message: string; code?: string }, uncertain: boolean) => void;
    urgent?: boolean;
  }): Promise<boolean> {
    if (settingsDraft) saveSettings();
    changes = [...changes, o.change];
    recompute();
    queuedCount += 1;
    const saved = queue.then(async () => {
      const result = await o.action().catch(() => null);
      queuedCount -= 1;
      offline = result === null;
      changes = changes.filter((change) => change !== o.change);
      if (result?.ok) {
        const succeeded = result as W & { ok: true };
        confirm(o.onSaved?.(succeeded) ?? o.change);
        if (o.body) bodyLimitShown = false;
        urgent ||= o.urgent === true;
        if (o.message) notices.show(o.message);
      } else {
        const error = (result ?? { message: SAVE_ERROR }) as { message: string; code?: string };
        // Without a server response, or with the general error (the server may not have got the database response), it
        // is unknown whether this was saved
        const uncertain = error.message === SAVE_ERROR;
        urgent ||= uncertain || error.code === "stale";
        o.onFailed?.(error, uncertain);
        // A row body retries on every edit, so its dialog opens once and must not interrupt typing again
        if ((o.body && bodyLimitShown) || !notices.limit?.(result)) notices.error(error.message);
        else if (o.body) bodyLimitShown = true;
      }
      recompute();
      if (queuedCount === 0 && urgent) refreshData();
      return result?.ok === true;
    });
    queue = saved;
    return saved;
  }

  function saveSettings() {
    clearTimeout(settingsTimer);
    const draft = settingsDraft;
    settingsDraft = null;
    if (draft) void run({ change: applyStored(draft), action: () => server.saveTableSettings(blockId, draft) });
  }
  function applyStored({ views, active_view_id, column_widths }: StoredSettings): Change {
    return (s) => ({ ...s, settings: applySettings(s.settings, { views, active_view_id, column_widths }) });
  }

  const writeCells = (values: Record<string, Record<string, CellValue>>) => run({ change: setValues(values), action: () => server.setRowValues(blockId, values) });

  function flushBody() {
    clearTimeout(bodyTimer);
    if (settingsDraft) saveSettings();
    for (const [id, blocks] of [...drafts]) {
      if (id === heldRow) continue;
      drafts.delete(id);
      if (!state.rows.some((r) => r.id === id)) continue;
      const batch = { id, blocks };
      sending = [...sending, batch];
      let version = 0;
      const withBody = (patch: Partial<PageRow>, when: (r: PageRow) => boolean): Change => (s) => ({ ...s, rows: s.rows.map((r) => (r.id === id && when(r) ? { ...r, ...patch } : r)) });
      const { removed, restored } = trackers.get(id)!(blocks);
      const savedBody = (body: DocBlock[], bodyVersion: number) => withBody({ body, bodyVersion }, (r) => r.bodyVersion <= bodyVersion);
      void run({
        body: true,
        change: withBody({ body: blocks }, () => true),
        action: async () => {
          const uncertain = uncertainBodies.get(id);
          if (uncertain) {
            version = uncertain.version;
            const p = await server.saveRowBody(id, uncertain.blocks, version, [], []);
            uncertainBodies.delete(id);
            if (p.ok) confirm(savedBody(uncertain.blocks, p.version));
            else if (p.code) return p;
          }
          // The version is read only now: an earlier save in the queue may have raised it
          version = staleVersions.get(id) ?? base.rows.find((r) => r.id === id)?.bodyVersion ?? 0;
          uncertainBodies.set(id, { blocks, version });
          const result = await server.saveRowBody(id, blocks, version, removed, restored);
          // An error without a code does not tell either whether the database managed to save
          if (result.ok || result.code) uncertainBodies.delete(id);
          return result;
        },
        onSaved: (result) => {
          sending = sending.filter((x) => x !== batch);
          return savedBody(blocks, result.version);
        },
        onFailed: ({ code }) => {
          sending = sending.filter((x) => x !== batch);
          if (code === "conflict" && dropsLostBodies) {
            drafts.delete(id);
            trackers.delete(id);
            urgent = true;
            return;
          }
          if (code === "conflict") staleVersions.set(id, version);
          // The text stays on screen and is saved again with the next change or on leaving
          if (!drafts.has(id) && !sending.some((x) => x.id === id)) drafts.set(id, blocks);
        },
      });
    }
  }

  const actions: Actions = {
    setDatabase: (patch) => run({ change: (s) => ({ ...s, ...patch }), action: () => server.setDatabase(blockId, patch) }),
    start({ title, settings, fields, rows, toast: message }) {
      const newRows = rows.map((r): PageRow => ({ ...r, deletedAt: null, body: [], bodyVersion: 0, icon: "" }));
      return run({
        change: () => ({ title, fresh: false, fields: inOrder(fields), rows: [...newRows].sort(byPosition), settings: readSettings(settings, fields) }),
        action: () => server.fillDatabase(blockId, fillInput({ title, settings, fields, rows })),
        message,
      });
    },

    setCell(rowId, fieldId, value) {
      const r = state.rows.find((x) => x.id === rowId);
      if (!r || (r.values[fieldId] ?? null) === value) return Promise.resolve(true);
      return writeCells({ [rowId]: { [fieldId]: value } });
    },
    setCells(ids, fieldId, value) {
      if (ids.length > 500) return tooMany();
      return ids.length ? writeCells(Object.fromEntries(ids.map((id) => [id, { [fieldId]: value }]))) : Promise.resolve(true);
    },
    createOption(fieldId, label, rowIds) {
      const field = state.fields.find((f) => f.id === fieldId);
      const trimmed = label.trim().slice(0, 60);
      const options = field?.config.options ?? [];
      if (!field || !trimmed) return Promise.resolve(false);
      if (options.length >= MAX_OPTIONS) {
        notices.error(TOO_MANY_OPTIONS);
        return Promise.resolve(false);
      }
      const isStatus = field.type === "status";
      const added: FieldOption = { id: crypto.randomUUID(), label: trimmed, color: optionColor(isStatus ? "status" : "select", options.length) };
      const withOption = (option: FieldOption): Change => (s) =>
        setValues(Object.fromEntries(rowIds.map((id) => [id, { [fieldId]: option.id }])))({
          ...s,
          fields: s.fields.map((f) => (f.id === fieldId && !f.config.options?.some((o) => o.id === option.id) ? { ...f, config: { ...f.config, options: [...(f.config.options ?? []), option] } } : f)),
        });
      return run({
        change: withOption(added),
        action: () => server.addOption(fieldId, added, rowIds),
        // An option with this name may already exist from another tab: the rows then have that one
        onSaved: (result) => withOption(result.option),
      });
    },

    setIcon(rowId, icon) {
      const before = state.rows.find((r) => r.id === rowId);
      if (!before || before.icon === icon) return Promise.resolve(true);
      const withIcon: Change = (s) => ({ ...s, rows: s.rows.map((r) => (r.id === rowId ? { ...r, icon } : r)) });
      return run({ change: withIcon, action: () => server.setRowIcon(rowId, icon) });
    },

    addRow({ name = "", parentId = null, values: given = {} } = {}) {
      const titleColumn = titleField(state.fields);
      const trimmed = name.trim();
      // A retry after a lost response keeps the id; a row without a name is new every time
      const key = trimmed && `${parentId ?? ""}|${trimmed.toLowerCase()}`;
      const id = (key && uncertainRows.get(key)) || crypto.randomUUID();
      uncertainRows.delete(key);
      const values = { ...newRowValues(state.fields, today), ...given, ...(titleColumn && trimmed && { [titleColumn.id]: trimmed }) };
      const position = state.rows.reduce((m, r) => Math.max(m, r.position), -1) + 1;
      const saved = run({
        change: insert([{ id, parentId, values, position, deletedAt: null, body: [], bodyVersion: 0, icon: "" }]),
        action: () => server.insertRow(blockId, { id, parentId, values }),
        onFailed: (_, uncertain) => void (uncertain && key && uncertainRows.set(key, id)),
      });
      if (state.fresh) void actions.setDatabase({ fresh: false });
      return { id, saved };
    },
    deleteRows(ids) {
      if (ids.length > 500) return tooMany();
      flushBody();
      // A child selected together with its parent goes with the parent
      const topIds = state.rows.filter((r) => ids.includes(r.id) && !(r.parentId && ids.includes(r.parentId))).map((r) => r.id);
      if (!topIds.length) return Promise.resolve(true);
      return run({ change: removeRows(topIds), action: () => server.deletePageRows(topIds) });
    },
    duplicate(ids) {
      if (ids.length > 500) return tooMany();
      flushBody();
      const { rows, fields } = state;
      const titleColumn = titleField(fields);
      const sources = rows.filter((r) => ids.includes(r.id) && !(r.parentId && ids.includes(r.parentId)));
      if (!titleColumn || !sources.length) return Promise.resolve(true);
      const pairs: { source: PageRow; copy: PageRow; title?: string }[] = [];
      for (const source of sources) {
        const addCopy = (r: PageRow, parentId: string | null, title?: string) => {
          const id = crypto.randomUUID();
          const values = title === undefined ? r.values : { ...r.values, [titleColumn.id]: title };
          pairs.push({ source: r, title, copy: { ...r, id, parentId, values, position: source.position + 1 + pairs.length, bodyVersion: 0 } });
          return id;
        };
        const id = addCopy(source, source.parentId, source.values[titleColumn.id] ? `${rowTitle(source, fields)} (kopia)` : undefined);
        for (const child of childrenOf(source.id, rows)) addCopy(child, id);
      }
      const copied = pairs.map((pair) => pair.copy);
      return run({
        change: insert(copied, true),
        action: () => server.copyRows(blockId, pairs.map(({ source, copy, title }) => ({ from: source.id, id: copy.id, parentId: copy.parentId, position: copy.position, title }))),
        // Databases from the body got new ids in the copy
        onSaved: ({ bodies }) => (s) => ({ ...insert(copied, true)(s), rows: insert(copied, true)(s).rows.map((r) => (bodies[r.id] ? { ...r, body: bodies[r.id] } : r)) }),
      });
    },

    moveRows({ ids, positions, parents, values, unsort }) {
      if (ids.length > 500) return tooMany();
      const places = { positions, parents, values };
      const settings = unsort ? storedSettings(applySettings(state.settings, { sort: [] })) : null;
      return run({
        change: (s) => (settings ? applyStored(settings) : (x: State) => x)(placeRows(places)(s)),
        action: () => server.movePageRows(blockId, { ...places, settings }),
        ...(unsort && { message: "Sortowanie wyłączone" }),
      });
    },

    addField(draft, message) {
      const field = fieldFromDraft(draft, crypto.randomUUID(), state.fields.reduce((m, f) => Math.max(m, f.position), -1) + 1);
      const firstOption = field.type === "status" ? field.config.options?.[0]?.id : undefined;
      return run({
        change: (s) =>
          s.fields.some((f) => f.id === field.id) ? s : { ...s, fields: inOrder([...s.fields, field]), rows: firstOption ? s.rows.map((r) => withValues(r, { [field.id]: firstOption })) : s.rows },
        action: () => server.addColumn(blockId, field.id, draft, field.position),
        message: message ?? (field.config.show_in_calendar ? calendarNote(field.name, true) : undefined),
      });
    },
    saveField(id, draft) {
      const oldField = state.fields.find((f) => f.id === id);
      if (!oldField) return Promise.resolve(false);
      const inCalendar = [oldField, planColumnChange(oldField, draft, []).field].map((f) => f.type === "date" && f.config.show_in_calendar === true);
      return run({
        change: (s) => {
          const f = s.fields.find((x) => x.id === id);
          if (!f) return s;
          const plan = planColumnChange(f, draft, s.rows);
          return {
            ...s,
            fields: s.fields.map((x) => (x.id === id ? plan.field : x)),
            rows: s.rows.map((r) => (r.id in plan.values ? withValues(r, { [id]: plan.values[r.id] }) : r)),
            settings: settingsAfterChange(s.settings, f, plan.field) ?? s.settings,
          };
        },
        action: () => server.saveColumn(blockId, id, draft),
        ...(inCalendar[0] !== inCalendar[1] && { message: calendarNote(draft.name.trim(), inCalendar[1]) }),
      });
    },
    deleteField(id) {
      const field = state.fields.find((f) => f.id === id);
      if (!field || field.isTitle) return Promise.resolve(false);
      return run({ change: withoutColumn(id), action: () => server.deleteColumn(blockId, id) });
    },
    moveField(id, to) {
      const order = movedOrder(state.fields, state.settings, id, to);
      if (order.every((x, i) => x === state.fields[i].id)) return Promise.resolve(true);
      return run({
        change: (s) => ({ ...s, fields: inOrder(s.fields.map((f) => (order.includes(f.id) ? { ...f, position: order.indexOf(f.id) } : f))) }),
        action: () => server.reorderFields(blockId, order),
      });
    },
    setWidth(id, px) {
      const rest = { ...state.settings.column_widths };
      delete rest[id];
      actions.setSettings({ column_widths: px === null ? rest : { ...rest, [id]: Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, px))) } });
    },
    setSettings(patch) {
      settingsDraft = storedSettings(applySettings(state.settings, patch));
      recompute();
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(saveSettings, SETTINGS_DELAY);
    },

    setBody(rowId, blocks) {
      const row = state.rows.find((r) => r.id === rowId);
      if (!row) return;
      if (!trackers.has(rowId)) trackers.set(rowId, refTracker(row.body));
      // On every change, not only on save: a database inserted and undone in between must also go to the trash
      trackers.get(rowId)!(blocks);
      drafts.set(rowId, blocks);
      recompute();
      clearTimeout(bodyTimer);
      bodyTimer = setTimeout(flushBody, BODY_DELAY);
    },
    flushBody,

    importRows(freshPlan) {
      if (freshPlan.error || !freshPlan.rows.length) return Promise.resolve(false);
      const fingerprint = importFingerprint(freshPlan);
      const plan = uncertainImport?.fingerprint === fingerprint ? uncertainImport.plan : freshPlan;
      uncertainImport = null;
      const newRows = plan.rows.map((r): PageRow => ({ ...r, deletedAt: null, body: [], bodyVersion: 0, icon: "" }));
      const newColumns = plan.newFields.map((f) => f.id);
      const columns = [...state.fields.map((f) => f.id), ...newColumns].filter((id) => plan.rows.some((r) => id in r.values));
      const withOptions = (f: PageField, options = plan.newOptions[f.id]): PageField => {
        const existing = f.config.options ?? [];
        return options ? { ...f, config: { ...f.config, options: [...existing, ...options.filter((o) => !existing.some((x) => x.id === o.id))] } } : f;
      };
      return run({
        change: (s) => insert(newRows)({ ...s, fields: inOrder([...s.fields.map((f) => withOptions(f)), ...plan.newFields.filter((n) => !s.fields.some((f) => f.id === n.id))]) }),
        action: () =>
          server.importRows(blockId, {
            fields: plan.newFields.map(({ id, name, type, config, position }) => ({ id, name, type, config, position })),
            options: plan.newOptions,
            columns,
            rows: plan.rows.map(({ id, parentId, position, values }) => ({ id, parentId, position, cells: columns.map((c) => values[c] ?? null) })),
          }),
        onFailed: (_, uncertain) => void (uncertain && (uncertainImport = { fingerprint, plan })),
        message: `Dodano ${rowsLabel(newRows.length)} z pliku`,
      });
    },

    episode(rowId, which) {
      const r = topRows(state.rows).find((x) => x.id === rowId);
      const step = r && (which === "next" ? nextEpisode(r, state.fields) : endSeason(r, state.fields));
      return step ? writeCells({ [rowId]: step }) : Promise.resolve(false);
    },
  };
  const calendarNote = (name: string, shown: boolean) => `Daty z kolumny „${name}” ${shown ? "widać w Kalendarzu" : "zniknęły z Kalendarza"}`;
  function tooMany(): Promise<boolean> {
    notices.error(TOO_MANY_ROWS);
    return Promise.resolve(false);
  }

  // One object per state: useSyncExternalStore compares it with ===
  let snapshot: { state: State; store: DatabaseStore } | null = null;
  return {
    id: blockId,
    actions,
    get(): DatabaseStore {
      if (snapshot?.state !== state) snapshot = { state, store: { ...state, ...actions, id: blockId, today } };
      return snapshot.store;
    },
    subscribe(f: () => void) {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    // New server data replaces the base, while queued changes and unsent bodies stay on top
    adopt(next: LoadedDatabase, day = today) {
      if (next === source) return;
      today = day;
      source = next;
      uncertainRows.clear();
      uncertainImport = null;
      const oldRows = new Map(base.rows.map((r) => [r.id, r]));
      const freshBase = fromData(next);
      // A body changed in another tab under our unsaved text: the save must be rejected instead of overwriting it
      for (const r of freshBase.rows) {
        const uncertain = uncertainBodies.get(r.id);
        const ours = [...sending.filter((x) => x.id === r.id), ...(uncertain ? [uncertain] : [])];
        const previousRow = oldRows.get(r.id);
        if (!previousRow || (!ours.length && !drafts.has(r.id)) || staleVersions.has(r.id) || r.bodyVersion <= previousRow.bodyVersion) continue;
        if (!ours.some((x) => stamp(x.blocks) === stamp(r.body))) staleVersions.set(r.id, previousRow.bodyVersion);
      }
      confirmed = confirmed.filter((p) => p.at > Date.now() - FRESH_MS);
      base = confirmed.reduce((s, p) => p.change(s), freshBase);
      recompute();
    },
    // As in the page document (doc-store), for a database in the body of a row
    async detach<R extends { ok: boolean }>(rowId: string, ref: string, move: (version: number) => Promise<(R & { ok: false }) | { ok: true; version: number } | null>) {
      flushBody();
      heldRow = rowId;
      const job = queue.then(() => {
        const row = base.rows.find((r) => r.id === rowId);
        return !row || staleVersions.has(rowId) || uncertainBodies.has(rowId) ? { ok: false as const, message: MOVE_UNSAVED } : move(row.bodyVersion).catch(() => null);
      });
      queue = job;
      const result = await job;
      heldRow = null;
      if (result?.ok) {
        staleVersions.delete(rowId);
        confirm((s) => ({ ...s, rows: s.rows.map((r) => (r.id === rowId && r.bodyVersion <= result.version ? { ...r, body: docWithout(r.body, ref), bodyVersion: result.version } : r)) }));
        if (drafts.has(rowId)) drafts.set(rowId, docWithout(drafts.get(rowId)!, ref));
        recompute();
      }
      if (drafts.size) {
        clearTimeout(bodyTimer);
        bodyTimer = setTimeout(flushBody, BODY_DELAY);
      }
      return result;
    },
    dropRows(ids: string[]) {
      for (const id of ids) movedOut.add(id);
      confirm((s) => removeRows(movedOut)(s));
      recompute();
    },
    // Rows on their way here, perhaps back after a moment
    expectRows: (ids: string[]) => ids.forEach((id) => movedOut.delete(id)),
    unsaved: () => queuedCount > 0 || drafts.size > 0 || settingsDraft !== null,
    idle: () => queue,
    // Leaving the page: the last characters get saved, then other screens fetch new data. Returns whether there was
    // anything to save.
    async leave(): Promise<boolean> {
      flushBody();
      await queue;
      const changed = dirty;
      dirty = urgent = false;
      return changed;
    },
  };
}
export type DatabaseEngine = ReturnType<typeof createDatabaseEngine>;
