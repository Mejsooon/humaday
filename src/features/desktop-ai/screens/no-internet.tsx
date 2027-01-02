"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { subscribeToNetwork } from "@/components/shell/offline-bar";
import { Button } from "@/components/ui/button";

// The system can report no network although there is one (a VPN, a virtual card), so the person can check it
export function useInternet() {
  const isOnline = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine, () => true);
  const [isReached, setIsReached] = useState(false);
  useEffect(() => {
    const forget = () => setIsReached(false);
    window.addEventListener("offline", forget);
    return () => window.removeEventListener("offline", forget);
  }, []);
  async function check() {
    const response = await fetch("/icons/icon-192.png", { method: "HEAD", cache: "no-store" }).catch(() => null);
    if (response?.ok) setIsReached(true);
  }
  return { isOffline: !isOnline && !isReached, check };
}

export function NoInternet({ check, className = "" }: { check: () => Promise<void>; className?: string }) {
  const [isChecking, setIsChecking] = useState(false);
  return (
    <div className={`flex items-center gap-3 rounded-[10px] border border-border bg-[#fafaf9] py-2 pr-2 pl-3.5 text-[13px] leading-[19px] text-[#52525b] ${className}`}>
      <span role="status" className="min-w-0 flex-1">
        <b className="font-medium text-foreground">Brak internetu.</b> Napisane pytanie zostaje tutaj. Wyślesz je, gdy wróci sieć.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-disabled={isChecking}
        onClick={async () => {
          if (isChecking) return;
          setIsChecking(true);
          await check();
          setIsChecking(false);
        }}
        className="h-8 flex-none bg-white px-3 text-[13px] text-foreground aria-disabled:opacity-60"
      >
        Sprawdź ponownie
      </Button>
    </div>
  );
}
