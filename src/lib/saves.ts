"use client";

// Saves of the whole app that run in the background. A change shows at once on every screen of its `scope`, and the saves
// with the same `key` go one after another. It lives outside of React, so changing the tab neither stops a save nor
// hides its error.
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { showLimit } from "@/features/plan/limits";
import type { ActionResult } from "./action-result";
import { beginSave } from "./unsaved";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

// ids = the ids the change was written with (a stand-in one may have a real one by now)
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each scope has its own data; useSaves and save() type it
type Change = (data: any) => any;
type Shown = { id: number; scope: string; change: Change; ids: string[]; savedAt?: number };
type Save = {
  id: number;
  scope: string;
  change: Change;
  ids: string[];
  creates: boolean;
  deletes: boolean;
  // Only marks a place in the queue (afterSaves)
  waits?: boolean;
  splitId?: string;
  send: () => Promise<ActionResult | null>;
  onSaved?: () => void;
  retry?: () => void;
  finish: (saved: boolean) => void;
  end: () => void;
};

// `version` grows with every finished save, so a screen can tell whether its data came before or after it
let state: { version: number; shown: Shown[] } = { version: 0, shown: [] };
const EMPTY = state;
const listeners = new Set<() => void>();
function setState(next: typeof state) {
  state = next;
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

let lastId = 0;
const queues = new Map<string, Save[]>();
// refused = the server said no, so sending it again by itself would only block the newer changes
type Failure = { saves: Save[]; toastId: string; refused: boolean };
const failed = new Map<string, Failure>();
// A series of blocks made by a split has a stand-in id until the server answers. It shares the queue of the series it came from.
const realIds = new Map<string, string>();
const queueOf = new Map<string, string>();
const queueKey = (key: string) => queueOf.get(key) ?? key;

export const realId = (id: string) => realIds.get(id) ?? id;

function forget(key: string) {
  failed.get(key)?.saves.forEach((save) => save.end());
  failed.delete(key);
}

// Takes the failed saves out, together with their toast
function takeFailed(key: string): Failure | undefined {
  const failure = failed.get(key);
  if (!failure) return undefined;
  failed.delete(key);
  toast.dismiss(failure.toastId);
  return failure;
}

// Before signing out: what is still on its way gets a moment to be saved
export async function finishSaves(limitMs = 5000) {
  const until = Date.now() + limitMs;
  while (queues.size > 0 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
}

// After it the next account can neither see nor retry the changes of this one
export function clearSaves() {
  for (const key of [...failed.keys()]) takeFailed(key)?.saves.forEach((save) => save.end());
  const stopped = [...queues.values()].flat();
  queues.clear();
  for (const save of stopped) {
    save.end();
    save.finish(false);
  }
  realIds.clear();
  queueOf.clear();
  setState({ version: state.version + 1, shown: [] });
}

function enqueue(key: string, saves: Save[], retrying = false) {
  // What failed earlier goes first and in its order, so the last choice still wins and nothing is lost. Not a failed
  // delete: what it was to delete is back on the screen, and the user goes on with it. Only "Ponów" sends it again.
  const failure = takeFailed(key);
  let orphaned = false;
  for (const save of failure?.saves ?? []) {
    if (failure!.refused && !retrying) save.end();
    else if (!retrying && (save.deletes || orphaned)) {
      if (!save.deletes) toast.error(SAVE_ERROR);
      // The later changes counted on it
      orphaned ||= save.creates;
      save.end();
    } else if (save.retry) {
      save.end();
      save.retry();
    } else push(key, [save]);
  }
  push(key, saves);
}

function push(key: string, added: Save[]) {
  if (added.length === 0) return;
  setState({ ...state, shown: [...state.shown, ...added.map(({ id, scope, change, ids }) => ({ id, scope, change, ids }))] });
  const queue = queues.get(key);
  if (queue) queue.push(...added);
  else {
    queues.set(key, added);
    void run(key, added);
  }
}

async function run(key: string, queue: Save[]) {
  while (queue.length > 0) {
    const save = queue[0];
    const result = await save.send().catch(() => null);
    // Cleared in the meantime (signed out)
    if (queues.get(key) !== queue) return;
    queue.shift();
    if (result?.ok) {
      if (save.splitId && result.id) {
        realIds.set(save.splitId, result.id);
        queueOf.set(result.id, key);
      }
      const version = state.version + 1;
      setState({ version, shown: state.shown.map((s) => (s.id === save.id ? { ...s, savedAt: version } : s)) });
      save.end();
      save.finish(true);
      save.onSaved?.();
      continue;
    }
    const refusal = result && !result.ok && result.message !== SAVE_ERROR ? result.message : null;
    const message = refusal ?? SAVE_ERROR;
    const needsThis = (s: Save) => save.creates || (save.splitId !== undefined && s.ids.includes(save.splitId));
    if (refusal && queue.some((s) => !s.waits && !needsThis(s))) {
      // Newer changes are waiting, and they do not need this one
      const dropped = [save, ...queue.filter(needsThis)];
      queue.splice(0, queue.length, ...queue.filter((s) => !needsThis(s)));
      setState({ ...state, shown: state.shown.filter((s) => !dropped.some((d) => d.id === s.id)) });
      dropped.forEach((s) => {
        s.end();
        s.finish(false);
      });
      if (!showLimit(result)) toast.error(message);
      continue;
    }
    // Otherwise the later changes counted on this one, so they wait for "Ponów" together and in order: an
    // old change never lands on top of a newer one
    const rest = queue.splice(0);
    const dropped = [save, ...rest.filter((s) => save.creates || !s.waits)];
    queue.push(...rest.filter((s) => !dropped.includes(s)));
    const lost = dropped.filter((s) => !s.waits);
    // A new id every time: sonner is still closing the toast of the previous try and would take this one with it
    const failure: Failure = { saves: [...(takeFailed(key)?.saves ?? []), ...lost], toastId: `unsaved-${key}-${++lastId}`, refused: refusal !== null };
    failed.set(key, failure);
    setState({ ...state, shown: state.shown.filter((s) => !lost.some((l) => l.id === s.id)) });
    dropped.forEach((s) => s.finish(false));
    showLimit(result);
    toast.error(message, {
      id: failure.toastId,
      // Until the user decides: the toast is the only place that still has what they typed
      duration: Infinity,
      action: { label: "Ponów", onClick: () => enqueue(key, [], true) },
      // Sonner also calls this, a moment later, for a toast that "Ponów" or a newer change closed
      onDismiss: () => failed.get(key) === failure && forget(key),
    });
  }
  queues.delete(key);
}

// `change` is applied to the data of every screen of the scope, so it has to skip what the screen does not have. `send`
// gets the id the server knows. onSaved runs after every success, also one after "Ponów"; the promise tells about the
// first try. `creates`: the later changes of the key need this one. `deletes`: after an error only "Ponów" sends it
// again, a newer change does not. `retry` replaces sending the save again after an error.
export function save<D, R extends ActionResult>({
  scope,
  key: id,
  change,
  send,
  onSaved,
  creates = false,
  deletes = false,
  splitId,
  retry,
}: {
  scope: string;
  key: string;
  change: (data: D) => D;
  send: (realId: string) => Promise<R | null>;
  onSaved?: (result: Extract<R, { ok: true }>) => void;
  creates?: boolean;
  deletes?: boolean;
  splitId?: string;
  retry?: () => void;
}): Promise<boolean> {
  const key = queueKey(id);
  if (splitId) queueOf.set(splitId, key);
  return new Promise((finish) => {
    let result: R | null = null;
    enqueue(key, [
      {
        id: ++lastId,
        scope,
        change,
        ids: splitId ? [id, splitId] : [id],
        creates,
        deletes,
        splitId,
        retry,
        send: async () => (result = await send(realId(id))),
        onSaved: () => onSaved?.(result as Extract<R, { ok: true }>),
        finish,
        end: beginSave(),
      },
    ]);
  });
}

// For saves kept elsewhere (statuses on Today, tasks): they wait until the thing itself is saved. `superseded` = it was
// not, and its own message is already on the screen.
export async function afterSaves<R extends ActionResult>(key: string, action: (realId: string) => Promise<R>): Promise<R | { ok: false; message: string; superseded: true }> {
  const queue = queues.get(queueKey(key));
  if (queue && queue.length > 0) {
    const created = await new Promise<boolean>((resolve) => {
      queue.push({ id: ++lastId, scope: "", change: (d) => d, ids: [], creates: false, deletes: false, waits: true, send: async () => ({ ok: true }), finish: resolve, end: () => {} });
    });
    if (!created) return { ok: false, message: SAVE_ERROR, superseded: true };
  }
  return action(realId(key));
}

type Apply<T> = (data: T, shown: { change: (data: T) => T; ids: string[] }) => T;
const applyPlain = <T,>(data: T, { change }: { change: (data: T) => T }) => change(data);

// `data` = `server` with the screen's own changes. A saved change stays until the screen gets server data newer than it.
export function useSaves<T>(scope: string, server: unknown, data: T, apply: Apply<T> = applyPlain): T {
  const { version, shown } = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const [seen, setSeen] = useState({ server, version });
  let current = seen;
  if (seen.server !== server) {
    current = { server, version };
    setSeen(current);
  }
  const since = current.version;
  return useMemo(
    () => shown.filter((s) => s.scope === scope && (s.savedAt === undefined || s.savedAt > since)).reduce((d, s) => apply(d, s), data),
    [scope, data, shown, since, apply],
  );
}
