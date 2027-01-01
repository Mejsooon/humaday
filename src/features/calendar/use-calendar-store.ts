"use client";

// Data = the server data with the changes that still wait for their action applied on top
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/action-result";
import { beginSave } from "@/lib/unsaved";
import { useBlockSaves } from "./block-saves";
import type { CalendarData } from "./load-calendar";

export type CalendarChange = (data: CalendarData) => CalendarData;

// source = the server data the change was made on, so that it is not merged into a newer base a second time
type PendingChange = { id: number; change: CalendarChange; source: CalendarData };

type State = {
  source: CalendarData; // the current server data
  base: CalendarData; // source + the changes confirmed before new data arrived
  queue: PendingChange[];
};

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

export function useCalendarStore(initial: CalendarData) {
  const [state, setState] = useState<State>({
    source: initial,
    base: initial,
    queue: [],
  });
  const lastId = useRef(0);
  // The number of the item's last change: "Ponów" of an older toast does not restore a choice changed since
  const latestIds = useRef(new Map<string, number>());
  // "Ponów" may come after new server data
  const latest = useRef(initial);
  useEffect(() => {
    latest.current = initial;
  }, [initial]);

  // New server data (another prop identity) becomes the base: Next 16 (Activity) keeps a hidden route in memory and
  // does not mount it again. Changes whose actions still run are applied on top of the new base and disappear only when
  // their own action ends.
  let current = state;
  if (state.source !== initial) {
    current = { source: initial, base: initial, queue: state.queue };
    setState(current);
  }

  const applyOptimistic = useCallback(
    async function apply(
      change: CalendarChange,
      action: () => Promise<ActionResult>,
      // A change that can be applied twice without effect also goes into newer server data. Needed when the save waited
      // in a queue and the data of an earlier save has already arrived.
      repeatable = false,
      // The task or habit the save is about. Only a save with it has "Ponów", so its action must be safe to send again.
      item?: string,
    ): Promise<boolean> {
      const id = ++lastId.current;
      if (item) latestIds.current.set(item, id);
      const source = latest.current;
      const end = beginSave();
      setState((s) => ({
        ...s,
        queue: [...s.queue, { id, change, source }],
      }));

      let succeeded = false;
      // A newer choice replaced this save: the change disappears without a toast, the newer one reports the result
      let superseded = false;
      let message = SAVE_ERROR;
      try {
        const result = await action();
        succeeded = result.ok;
        superseded = "superseded" in result;
        if (!result.ok && result.message) message = result.message;
      } catch {
        succeeded = false;
      }

      end();
      setState((s) => {
        const rest = s.queue.filter((p) => p.id !== id);
        // Success: the change goes into the base if the base comes from the same server data (after a refresh the
        // server already has it); an error: the change disappears
        return succeeded && (repeatable || s.source === source)
          ? { ...s, base: change(s.base), queue: rest }
          : { ...s, queue: rest };
      });
      if (!succeeded && !superseded) {
        if (item) toast.error(message, { action: { label: "Ponów", onClick: () => latestIds.current.get(item) === id && void apply(change, action, repeatable, item) } });
        else toast.error(message);
      }
      return succeeded;
    },
    [],
  );

  const own = current.queue.reduce((d, p) => p.change(d), current.base);
  const data = useBlockSaves(initial, own);
  return { data, pending: current.queue.length, applyOptimistic };
}
