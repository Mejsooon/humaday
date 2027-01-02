"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import type { AskProgramData } from "@/features/desktop-ai/screens/ask-program";
import { AskLayer } from "./ask-layer";

// by: who answers: the assistant of the app, Claude outside of it, or the person's own AI in the desktop app
type AskContextValue = { on: boolean; by: "assistant" | "claude" | "program"; toggle: () => void; register: () => () => void };

const AskContext = createContext<AskContextValue | null>(null);

// A shorter look elsewhere does not refresh the page
const AWAY_MS = 2000;

// null = the account has no "Zapytaj"
export const useAsk = (): AskContextValue | null => useContext(AskContext);

// The "Zapytaj" mode of the screens whose header has its switch. claude: set when the
// questions go to Claude, which changes the plan outside of this page. null = no "Zapytaj". program: set in the desktop app,
// where the AI of the person answers in the bubble, whatever `claude` is.
export function AskProvider({ claude, program, children }: { claude?: { connected: boolean } | null; program?: AskProgramData | null; children: ReactNode }) {
  const { refresh } = useRouter();
  const by = program ? "program" : claude ? "claude" : "assistant";
  const inClaude = by === "claude";
  const isOff = !program && claude === null;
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
  const value = useMemo(() => ({ on, by, toggle, register }) as const, [on, by, toggle, register]);
  return (
    <AskContext value={isOff ? null : value}>
      {children}
      {on && !isOff && <AskLayer claude={program ? undefined : (claude ?? undefined)} program={program ?? undefined} onEnd={end} />}
    </AskContext>
  );
}
