// Saves of blocks: the shared queue plus the stand-in ids of a series made by a split
import type { ActionResult } from "@/lib/action-result";
import { realId, save, useSaves } from "@/lib/saves";
import type { BlockChange, BlockData } from "./block-change";

export { afterSaves as afterBlockSaves, realId as realBlockId } from "@/lib/saves";

const SCOPE = "blocks";

export function saveBlock<R extends ActionResult>({ blockId, ...options }: { blockId: string; change: BlockChange } & Omit<Parameters<typeof save<BlockData, R>>[0], "scope" | "key" | "change">) {
  return save<BlockData, R>({ ...options, scope: SCOPE, key: blockId });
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

// A change made before a split was saved knows the new series by its stand-in id, and the screen by the real one
function applyChange(data: BlockData, { change, ids }: { change: (d: BlockData) => BlockData; ids: string[] }): BlockData {
  const renamed = new Map(ids.flatMap((id) => (realId(id) === id ? [] : [[id, realId(id)] as const])));
  return renamed.size === 0 ? change(data) : renameBlocks(change(renameBlocks(data, inverted(renamed))), renamed);
}

// A screen has more than blocks
const applyBlockChange = <T extends BlockData>(data: T, shown: { change: (d: T) => T; ids: string[] }): T => ({ ...data, ...applyChange(data, shown as unknown as { change: BlockChange; ids: string[] }) });

// `data` = `server` with the screen's own changes
export function useBlockSaves<T extends BlockData>(server: unknown, data: T): T {
  return useSaves<T>(SCOPE, server, data, applyBlockChange);
}
