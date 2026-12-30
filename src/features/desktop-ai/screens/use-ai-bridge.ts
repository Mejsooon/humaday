import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import { desktopBridge, type AiBridge } from "@/lib/desktop";

// It is there from the start of the page or never
const subscribe = () => () => {};

// null = a browser, an older desktop app, and the first render, which has to be the same as on the server
export const useAiBridge = (): AiBridge | null =>
  useSyncExternalStore(
    subscribe,
    () => desktopBridge()?.ai ?? null,
    () => null,
  );

// For the screens that are only in the desktop app. The header of a browser can say that it is the app.
export function useAiBridgeOrLeave(): AiBridge | null {
  const { replace } = useRouter();
  useEffect(() => {
    if (!desktopBridge()?.ai) replace("/dzis");
  }, [replace]);
  return useAiBridge();
}
