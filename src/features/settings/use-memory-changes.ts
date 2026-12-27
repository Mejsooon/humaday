"use client";

// Forgetting deletes at once on the server, and "Cofnij" stores the same things again. Shared by the goals and the memory.
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { restoreMemories } from "@/features/assistant/actions";
import type { MemoryView } from "@/features/assistant/memory/memory-store";
import type { ActionResult } from "@/lib/action-result";
import { useTrackSave } from "./autosave";

// What a click here has made of a thing. It wins over the data of the page, which can be older.
export type ShownThing = { memory: MemoryView; isForgotten: boolean };
// saving: the number of the save on its way, so an earlier one does not settle a later click
type Change = ShownThing & { saving: number | null };

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

export function useMemoryChanges(memories: MemoryView[]) {
  const { refresh } = useRouter();
  const track = useTrackSave();
  const [changes, setChanges] = React.useState<Record<string, Change>>({});
  const [error, setError] = React.useState("");
  const [seen, setSeen] = React.useState(memories);
  // New data of the page has everything that was saved, except what was forgotten here
  if (seen !== memories) {
    setSeen(memories);
    setChanges((all) => Object.fromEntries(Object.entries(all).filter(([, c]) => c.isForgotten || c.saving !== null)));
  }
  // Next keeps the left screen in <Activity>, and other tabs are still Settings
  const isInSettings = usePathname().startsWith("/ustawienia");
  if (!isInSettings && Object.keys(changes).length > 0) setChanges({});

  // The newest first
  const shown: ShownThing[] = [...new Map([...memories.map((memory): [string, ShownThing] => [memory.id, { memory, isForgotten: false }]), ...Object.entries(changes)]).values()].sort((a, b) => {
    const [x, y] = [`${a.memory.createdAt} ${a.memory.id}`, `${b.memory.createdAt} ${b.memory.id}`];
    return x < y ? 1 : -1;
  });

  const saves = React.useRef(0);
  // Shown at once; a failed save goes back. Next sends server actions one after another, so quick clicks keep their order.
  async function change(rows: ShownThing[], save: () => Promise<ActionResult>): Promise<boolean> {
    const number = ++saves.current;
    const before = new Map(shown.map((s) => [s.memory.id, s]));
    setError("");
    setChanges((all) => ({ ...all, ...Object.fromEntries(rows.map((row) => [row.memory.id, { ...row, saving: number }])) }));
    const settle = (of: (change: Change) => ShownThing) =>
      setChanges((all) => Object.fromEntries(Object.entries(all).map(([id, c]) => [id, c.saving === number ? { ...of(c), saving: null } : c])));
    const result = await track(save()).catch(() => null);
    if (result?.ok) {
      settle((saved) => saved);
      return true;
    }
    settle(({ memory }) => before.get(memory.id)!);
    setError(result?.message ?? SAVE_ERROR);
    // The reply could have been lost, or another window has changed it
    refresh();
    return false;
  }
  return {
    shown,
    live: shown.filter((s) => !s.isForgotten),
    error,
    change,
    forget: (rows: ShownThing[], save: () => Promise<ActionResult>) => void change(rows.map(({ memory }) => ({ memory, isForgotten: true })), save),
    restore: (rows: ShownThing[]) => void change(rows.map(({ memory }) => ({ memory, isForgotten: false })), () => restoreMemories(rows.map((r) => r.memory))),
  };
}
