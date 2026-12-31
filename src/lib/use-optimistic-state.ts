"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { beginSave } from "./unsaved";

type Held<S, C> = { id: number; change: C; savedOn?: S };

// Server data with unsaved changes applied on top. `show(change)` puts a change on the screen and returns the function
// that ends it: saved = the change stays until the next server data brings it, not saved = it disappears.
//
// Not useOptimistic: it needs an async transition around the whole save, and until that ends React also holds back the
// router's transition, so no tab can be opened.
export function useOptimisticState<S, C>(server: S, apply: (state: S, change: C) => S): [state: S, show: (change: C) => (saved: boolean) => void] {
  const [held, setHeld] = useState<Held<S, C>[]>([]);
  const lastId = useRef(0);
  const latest = useRef(server);
  useLayoutEffect(() => {
    latest.current = server;
  }, [server]);

  const show = useCallback((change: C) => {
    const id = ++lastId.current;
    setHeld((list) => [...list.filter((h) => h.savedOn === undefined || h.savedOn === latest.current), { id, change }]);
    const end = beginSave();
    return (saved: boolean) => {
      end();
      setHeld((list) => list.flatMap((h) => (h.id !== id ? h : saved ? { ...h, savedOn: latest.current } : [])));
    };
  }, []);

  const state = held.reduce((s, h) => (h.savedOn === undefined || h.savedOn === server ? apply(s, h.change) : s), server);
  return [state, show];
}
