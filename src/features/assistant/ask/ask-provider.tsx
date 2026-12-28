"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { AskLayer } from "./ask-layer";

// inClaude: the question goes to Claude and not to the assistant of the app
type AskContextValue = { on: boolean; inClaude: boolean; toggle: () => void; register: () => () => void };

const AskContext = createContext<AskContextValue | null>(null);

// A shorter look elsewhere does not refresh the page
const AWAY_MS = 2000;

// null = the account has no "Zapytaj"
export const useAsk = (): AskContextValue | null => useContext(AskContext);

// The "Zapytaj" mode of the screens whose header has its switch. claude: set when the
// questions go to Claude, which changes the plan outside of this page. null = no "Zapytaj".
export function AskProvider({ claude, children }: { claude?: { connected: boolean } | null; children: ReactNode }) {
  const { refresh } = useRouter();
  const inClaude = claude != null;
  const [on, setOn] = useState(false);
  // Switches on the screen: Ctrl J works only where the header has one, and the mode ends where none is left
  const [switches, setSwitches] = useState(0);
  const path = usePathname();
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) {
    setSeenPath(path);
    setOn(false);
  }
  if (on && switches === 0) setOn(false);

  const toggle = useCallback(() => setOn((value) => !value), []);
  const register = useCallback(() => {
    setSwitches((count) => count + 1);
    return () => setSwitches((count) => count - 1);
  }, []);

  useEffect(() => {
    if (switches === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "j") return;
      e.preventDefault();
      toggle();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [switches, toggle]);

  // After the return from Claude: the changed plan, or the new connection
  useEffect(() => {
    if (!inClaude) return;
    let leftAt: number | null = null;
    const onBlur = () => {
      leftAt = Date.now();
    };
    const onFocus = () => {
      if (leftAt !== null && Date.now() - leftAt >= AWAY_MS) refresh();
      leftAt = null;
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [inClaude, refresh]);

  const end = useCallback(() => setOn(false), []);
  const value = useMemo(() => ({ on, inClaude, toggle, register }), [on, inClaude, toggle, register]);
  return (
    <AskContext value={claude === null ? null : value}>
      {children}
      {on && claude !== null && <AskLayer claude={claude} onEnd={end} />}
    </AskContext>
  );
}
