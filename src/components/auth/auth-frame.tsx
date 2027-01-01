"use client";

// The frame lives in layout.tsx, so the canvas survives moving between screens and the sun moves from one scene to the
// next.
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { SignOutForm } from "@/features/auth/sign-out-form";
import { CONNECT_PATH } from "@/features/mcp/connect-path";
import { COMPANY_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { LandscapeScene } from "./landscape-scene";
import { defaultScene, type AuthScene } from "./scenes";

const SetScene = React.createContext<(scene: AuthScene | null) => void>(() => {});

// Next may only hide the route instead of unmounting it, so leaving resets the scene as well
export function useAuthScene(scene: AuthScene) {
  const set = React.useContext(SetScene);
  const key = JSON.stringify(scene);
  React.useLayoutEffect(() => {
    set(JSON.parse(key) as AuthScene);
    return () => set(null);
  }, [set, key]);
}

// Empty on the server so that the HTML matches
const noChanges = () => () => {};
function localZone() {
  const now = new Date();
  const city = Intl.DateTimeFormat().resolvedOptions().timeZone?.split("/").pop()?.replace(/_/g, " ");
  const minutes = -now.getTimezoneOffset();
  const h = Math.trunc(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const utc = `UTC${minutes < 0 ? "−" : "+"}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
  return [city === "Warsaw" ? "Warszawa" : city, utc].filter(Boolean).join(" · ");
}

// Hard-coded: the current date is not allowed in a prerendered frame (cacheComponents)
const YEAR = 2026;

const ACTION = "h-8 px-3 text-[13.5px] hover:bg-black/[.04]";

export function AuthFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [ownScene, setOwnScene] = React.useState<AuthScene | null>(null);
  // A left screen may stay in the page, hidden, so its width counts only at its own address
  const mayBeWide = pathname === CONNECT_PATH;
  const scene = ownScene ?? defaultScene(pathname);
  const here = React.useSyncExternalStore(noChanges, localZone, () => "");

  return (
    <SetScene.Provider value={setOwnScene}>
      <div
        data-account=""
        className={cn(
          "grid h-dvh min-h-[760px] w-full flex-none grid-cols-[600px_minmax(0,1fr)] overflow-hidden bg-white text-sm leading-5 text-foreground max-[1100px]:grid-cols-1",
          mayBeWide && "has-[[data-wide]]:min-h-[600px] min-[1101px]:has-[[data-wide]]:grid-cols-[760px_minmax(0,1fr)]",
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-col border-r border-black/[.07] px-10 pt-6 pb-5">
          <header className="flex h-9 flex-none items-center justify-between">
            <Logo size={30} withWordmark />
            {pathname === "/konto-usuniete" || pathname === "/zanim-zaczniesz" || pathname === CONNECT_PATH ? (
              <SignOutForm>
                <Button type="submit" variant="ghost" className={ACTION}>
                  Wyloguj się
                </Button>
              </SignOutForm>
            ) : (
              <Button asChild variant="ghost" className={ACTION}>
                {pathname === "/logowanie" ? <Link href="/rejestracja">Załóż konto</Link> : <Link href="/logowanie">Zaloguj się</Link>}
              </Button>
            )}
          </header>
          {/* m-auto instead of alignment: a tall form scrolls from the top and keeps its heading */}
          <main id="tresc" className={cn(
              "flex min-h-0 flex-1 overflow-auto py-4",
              // The wide form keeps its buttons at the bottom: the padding keeps focused fields from hiding under them
              mayBeWide && "has-[[data-wide]]:scroll-pb-[320px] has-[[data-wide]]:pb-0",
            )}>
            <div className={cn("m-auto w-full max-w-[400px]", mayBeWide && "has-[[data-wide]]:max-w-[640px]")}>{children}</div>
          </main>
          <footer className={cn("kk-12 flex flex-none gap-2", mayBeWide && "[main:has([data-wide])+&]:pt-4")}>
            <span>© {YEAR} {COMPANY_NAME}</span>
            <span aria-hidden="true">·</span>
            <Link href="/prywatnosc" className="text-inherit no-underline hover:text-foreground hover:underline">
              Prywatność
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/regulamin" className="text-inherit no-underline hover:text-foreground hover:underline">
              Regulamin
            </Link>
            {here && (
              <>
                <span aria-hidden="true">·</span>
                <span>{here}</span>
              </>
            )}
          </footer>
        </div>

        <aside aria-label="Panel obok formularza" className="relative flex min-w-0 flex-col items-start justify-end overflow-hidden bg-[#d6e7ee] max-[1100px]:hidden">
          <LandscapeScene target={scene.landscape} />
          <div data-plate="" className="relative w-[560px] max-w-full bg-white px-10 pt-9 pb-10 has-[[data-note]]:pb-8">
            <h2 className="m-0 font-[family-name:var(--font-heading)] text-[46px] leading-[50px] font-medium tracking-[-.03em] text-balance text-[#101411]">{scene.title}</h2>
            <p className="m-0 mt-3.5 max-w-[440px] text-[17px] leading-[25px] text-[#4b544d]">{scene.text}</p>
            {scene.note && (
              <p data-note="" className="m-0 mt-[18px] max-w-[440px] text-[13px] leading-5 text-[#5b645d]">
                {scene.note}
              </p>
            )}
          </div>
        </aside>
      </div>
    </SetScene.Provider>
  );
}
