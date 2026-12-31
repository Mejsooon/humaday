"use client";

// Block saves of the whole app. A change shows at once in Calendar and on Today, whichever of them started it, and the
// saves of one block go one after another. It lives outside of React, so changing the tab neither stops a save nor hides
// its error.
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { ActionResult } from "@/lib/action-result";
import { beginSave } from "@/lib/unsaved";
import type { BlockChange, BlockData } from "./block-change";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

type Shown = { id: number; change: BlockChange; savedAt?: number };
type Save = {
  id: number;
  change: BlockChange;
  creates: boolean;
  // Only marks a place in the queue (afterBlockSaves)
  waits?: boolean;
  splitId?: string;
  send: () => Promise<ActionResult | null>;
  onSaved?: () => void;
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
const failed = new Map<string, Save[]>();
// A series made by a split has a stand-in id until the server answers. It shares the queue of the series it came from.
const realIds = new Map<string, string>();
const queueOf = new Map<string, string>();
const queueKey = (blockId: string) => queueOf.get(blockId) ?? blockId;

export const realBlockId = (blockId: string) => realIds.get(blockId) ?? blockId;

const failureToast = (key: string) => `unsaved-block-${key}`;

function forget(key: string) {
  failed.get(key)?.forEach((save) => save.end());
  failed.delete(key);
}

// Before signing out: what is still on its way gets a moment to be saved
export async function finishBlockSaves(limitMs = 5000) {
  const until = Date.now() + limitMs;
  while (queues.size > 0 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
}

// After it the next account can neither see nor retry the changes of this one
export function clearBlockSaves() {
  for (const key of [...failed.keys()]) {
    forget(key);
    toast.dismiss(failureToast(key));
  }
  for (const queue of queues.values()) queue.forEach((save) => save.end());
  queues.clear();
  realIds.clear();
  queueOf.clear();
  setState({ version: state.version + 1, shown: [] });
}

function enqueue(key: string, saves: Save[]) {
  // What failed earlier goes first, so the last choice still wins and nothing is lost
  const earlier = failed.get(key) ?? [];
  if (earlier.length > 0) {
    failed.delete(key);
    toast.dismiss(failureToast(key));
  }
  const added = [...earlier, ...saves];
  setState({ ...state, shown: [...state.shown, ...added.map(({ id, change }) => ({ id, change }))] });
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
    // The later changes of the block counted on this one, so they wait for "Ponów" together and in order: an old change
    // never lands on top of a newer one
    const rest = queue.splice(0);
    const dropped = [save, ...rest.filter((s) => save.creates || !s.waits)];
    queue.push(...rest.filter((s) => !dropped.includes(s)));
    const lost = dropped.filter((s) => !s.waits);
    const waiting = [...(failed.get(key) ?? []), ...lost];
    failed.set(key, waiting);
    setState({ ...state, shown: state.shown.filter((s) => !lost.some((l) => l.id === s.id)) });
    dropped.forEach((s) => s.finish(false));
    toast.error((result && !result.ok && result.message) || SAVE_ERROR, {
      id: failureToast(key),
      // Until the user decides: the toast is the only place that still has what they typed
      duration: Infinity,
      action: { label: "Ponów", onClick: () => enqueue(key, []) },
      // Sonner also calls this, a moment later, for a toast that "Ponów" or a newer change closed
      onDismiss: () => failed.get(key) === waiting && forget(key),
    });
  }
  queues.delete(key);
}

// `send` gets the id the server knows. onSaved runs after every success, also one after "Ponów"; the promise tells about
// the first try.
export function saveBlock<R extends ActionResult>({
  blockId,
  change,
  send,
  onSaved,
  creates = false,
  splitId,
}: {
  blockId: string;
  change: BlockChange;
  send: (realId: string) => Promise<R | null>;
  onSaved?: (result: Extract<R, { ok: true }>) => void;
  creates?: boolean;
  splitId?: string;
}): Promise<boolean> {
  const key = queueKey(blockId);
  if (splitId) queueOf.set(splitId, key);
  return new Promise((finish) => {
    let result: R | null = null;
    enqueue(key, [
      {
        id: ++lastId,
        change,
        creates,
        splitId,
        send: async () => (result = await send(realBlockId(blockId))),
        onSaved: () => onSaved?.(result as Extract<R, { ok: true }>),
        finish,
        end: beginSave(),
      },
    ]);
  });
}

// For saves kept elsewhere (statuses on Today, tasks): they wait until the block itself is saved. `superseded` = it was
// not, and its own message is already on the screen.
export async function afterBlockSaves<R extends ActionResult>(blockId: string, action: (realId: string) => Promise<R>): Promise<R | { ok: false; message: string; superseded: true }> {
  const queue = queues.get(queueKey(blockId));
  if (queue && queue.length > 0) {
    const created = await new Promise<boolean>((resolve) => {
      queue.push({ id: ++lastId, change: (d) => d, creates: false, waits: true, send: async () => ({ ok: true }), finish: resolve, end: () => {} });
    });
    if (!created) return { ok: false, message: SAVE_ERROR, superseded: true };
  }
  return action(realBlockId(blockId));
}

const inverted = (ids: Map<string, string>) => new Map([...ids].map(([standIn, real]) => [real, standIn]));

function renameBlocks(d: BlockData, ids: Map<string, string>): BlockData {
  const idOf = (id: string) => ids.get(id) ?? id;
  return {
    blocks: d.blocks.map((b) => (ids.has(b.id) ? { ...b, id: idOf(b.id) } : b)),
    exceptions: d.exceptions.map((e) => (ids.has(e.block_id) ? { ...e, block_id: idOf(e.block_id) } : e)),
    tasks: d.tasks.map((t) => (t.block_id && ids.has(t.block_id) ? { ...t, block_id: idOf(t.block_id) } : t)),
    statuses: d.statuses.map((s) => (ids.has(s.blockId) ? { ...s, blockId: idOf(s.blockId) } : s)),
    blockProjects: new Map([...d.blockProjects].map(([id, project]) => [idOf(id), project])),
  };
}

// Changes made before a split was saved know the new series by its stand-in id, and the screen by the real one
function applyChanges<T extends BlockData>(data: T, changes: Shown[]): T {
  const standIns = realIds.size > 0;
  const before = standIns ? renameBlocks(data, inverted(realIds)) : data;
  const after = changes.reduce<BlockData>((d, s) => s.change(d), before);
  return { ...data, ...(standIns ? renameBlocks(after, realIds) : after) };
}

// `data` = `server` with the screen's own changes. A saved change stays until the screen gets server data newer than it.
export function useBlockSaves<T extends BlockData>(server: unknown, data: T): T {
  const { version, shown } = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const [seen, setSeen] = useState({ server, version });
  let current = seen;
  if (seen.server !== server) {
    current = { server, version };
    setSeen(current);
  }
  const since = current.version;
  return useMemo(() => {
    const changes = shown.filter((s) => s.savedAt === undefined || s.savedAt > since);
    return changes.length === 0 ? data : applyChanges(data, changes);
  }, [data, shown, since]);
}
