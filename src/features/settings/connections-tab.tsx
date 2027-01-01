"use client";

// The connections tab: the apps connected through MCP, how to connect one, the limit and what they changed
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ChangeView } from "@/features/assistant/changes/change-store";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { APPS, type AppName } from "@/features/mcp/connect-path";
import { disconnectApp } from "@/features/mcp/disconnect-action";
import type { ConnectedApp, Connections } from "@/features/mcp/load-connections";
import { forgetOldApproval } from "@/features/mcp/reconnect-action";
import { isUnlimited, MONTHLY_CHANGES, planLabel } from "@/features/plan/limits";
import { plPlural } from "@/features/sport/model";
import { APP_NAME } from "@/lib/brand";
import { RecentChanges } from "./assistant-changes";
import { BTN_S, Foot, Row, RowIcon, Section, Seg, Used } from "./section";

const LINE = "border-t border-black/[.07]";
const DETAIL = "text-[12.5px] leading-[18px] text-muted-foreground [&_b]:font-medium [&_b]:text-[#3f3f46]";
const WARN = "text-[12.5px] leading-[18px] text-[#b45309]";
const FAILED = "Nie udało się rozłączyć. Spróbuj ponownie.";

// from: where it works; keeper: who keeps what it has read
const LOOK: Record<ConnectedApp["name"], { short: string; color: string; background: string; from: string; keeper: string }> = {
  Claude: { short: "CL", color: "#8a4b22", background: "#f6ece4", from: APPS.Claude.host, keeper: `w firmie ${APPS.Claude.company}` },
  ChatGPT: { short: "GP", color: "#10694f", background: "#e7f3ee", from: APPS.ChatGPT.host, keeper: `w firmie ${APPS.ChatGPT.company}` },
  Program: { short: "PR", color: "#3f3f46", background: "#f4f4f5", from: `rozmowa z AI w programie ${APP_NAME}`, keeper: "w firmie, której AI odpowiadało" },
};

// The buttons have the names from the help pages of Claude and ChatGPT. again: what to do there after losing access
const HOW: Record<AppName, { steps: string[]; again: string; hint: string; href: string }> = {
  Claude: {
    steps: ["Otwórz konektory w Claude i wybierz „Add”, a potem „Add custom connector”.", "Wklej adres i zatwierdź. Logowanie Claude wykryje sam.", `Kliknij „Connect”. Na stronie ${APP_NAME} wybierz, co Claude czyta i zmienia.`],
    again: `kliknij „Reconnect” przy ${APP_NAME}`,
    hint: "Darmowy Claude pozwala na jeden własny konektor",
    href: "https://claude.ai/customize/connectors",
  },
  ChatGPT: {
    steps: ["Otwórz wtyczki w ChatGPT, kliknij plus i wybierz „Add custom MCP server”.", `Wpisz nazwę ${APP_NAME}, wklej adres i potwierdź ostrzeżenie.`, `Połącz konto. Na stronie ${APP_NAME} wybierz, co ChatGPT czyta i zmienia.`],
    again: `wybierz ${APP_NAME} i połącz konto`,
    hint: "Nie każdy plan ChatGPT pozwala dodać własny serwer",
    href: "https://chatgpt.com/plugins",
  },
};

function Connected({ apps, canConnect }: { apps: ConnectedApp[]; canConnect: boolean }) {
  const [gone, setGone] = React.useState<string[]>([]);
  const [asked, setAsked] = React.useState<ConnectedApp | null>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  const [error, setError] = React.useState("");
  const [pending, startTransition] = React.useTransition();
  const router = useRouter();
  const shown = apps.filter(({ id }) => !gone.includes(id));
  const waiting = shown.filter(({ outdated }) => outdated).length;

  // The link opens the app in a new tab. The list is read again when the person comes back.
  function reconnect(id: string) {
    void forgetOldApproval(id).catch(() => {});
    window.addEventListener("focus", () => router.refresh(), { once: true });
  }

  function disconnect({ id, name }: ConnectedApp) {
    setError("");
    startTransition(async () => {
      const result = await disconnectApp(id).catch(() => null);
      if (!result?.ok) return setError(result?.message ?? FAILED);
      setGone((ids) => [...ids, id]);
      setIsOpen(false);
      toast(`${name} rozłączony`);
    });
  }

  return (
    <Section
      testId="connected-apps-card"
      nr="02"
      title="Połączone aplikacje"
      description="Czytają i zmieniają tylko to, na co pozwolisz przy łączeniu. Dane trafiają do firmy, która prowadzi aplikację, i obowiązują tam jej zasady."
      meta={waiting > 0 ? <Badge className="h-6 gap-1.5 rounded-[6px] bg-[#fdf4d7] px-[9px] text-[#7a5a06] before:size-1.5 before:rounded-[2px] before:bg-current">{plPlural(waiting, "czeka", "czekają", "czeka")} na ponowne połączenie</Badge> : shown.length === 0 ? "brak połączeń" : plPlural(shown.length, "połączona", "połączone", "połączonych")}
    >
      {shown.length === 0 && <Row title="Nic nie jest połączone" description={canConnect && "Adres i kroki są niżej. Potem zapytasz Claude o wszystko, na co pozwolisz."} />}
      {shown.map((app) => {
        const { short, from, color, background } = LOOK[app.name];
        return (
          <div key={app.id} role="group" aria-label={app.name} className={`flex items-start gap-5 px-7 py-5 ${LINE}`}>
            <RowIcon color={color} background={background}>{short}</RowIcon>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="text-sm leading-5 font-medium">{app.name}</div>
              {app.outdated ? (
                <>
                  <div className={WARN}>Nie ma teraz dostępu do Twoich danych.</div>
                  <div className={DETAIL}>
                    Zmieniliśmy treść zgody. Przeczytaj nową i połącz {app.name === "Program" ? `AI jeszcze raz w programie ${APP_NAME}.` : `${app.name} jeszcze raz: po otwarciu ${app.name} ${HOW[app.name].again}.`}
                  </div>
                </>
              ) : (
                <>
                  <div className={DETAIL}>
                    <b>Odczyt:</b> {app.read.join(", ") || "nic"}
                  </div>
                  <div className={DETAIL}>
                    <b>Modyfikacja:</b> {app.change.join(", ") || "nic"}
                  </div>
                </>
              )}
              {!app.outdated && app.closed.length > 0 && <div className={WARN}>Bez dostępu do danych o zdrowiu: {app.closed.join(", ")}. {app.needsConsent ? `Włącz zgodę w zakładce Konto, a potem rozłącz ${app.name} i połącz jeszcze raz.` : `Rozłącz ${app.name} i połącz jeszcze raz, żeby je udostępnić.`}</div>}
              <div className={DETAIL}>
                {from} · połączono {app.since}
              </div>
            </div>
            {app.outdated && app.name !== "Program" && canConnect && (
              <Button asChild className="-mr-2.5 px-4 has-[>svg]:px-4">
                <a href={HOW[app.name].href} target="_blank" rel="noreferrer" aria-label={`Połącz ponownie ${app.name}`} onClick={() => reconnect(app.id)}>
                  Połącz ponownie
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                </a>
              </Button>
            )}
            <Button
              variant="outline"
              className={BTN_S}
              aria-label={`Rozłącz ${app.name}`}
              onClick={() => {
                setError("");
                setAsked(app);
                setIsOpen(true);
              }}
            >
              Rozłącz
            </Button>
          </div>
        );
      })}
      {shown.length > 0 && <Foot text="Żeby wybrać inne moduły, rozłącz aplikację i połącz ją jeszcze raz" />}
      {asked && (
        <ConfirmDialog
          open={isOpen}
          onOpenChange={setIsOpen}
          title={`Rozłączyć ${asked.name}?`}
          description={`${asked.name} ${asked.outdated ? "nie ma już dostępu do Twoich danych. Po rozłączeniu zniknie też z tej listy." : `od razu straci dostęp do ${APP_NAME}.`} To, co już przeczytał, zostaje ${LOOK[asked.name].keeper}. Zrobione zmiany zostają i nadal możesz je cofnąć.`}
          confirmLabel="Rozłącz"
          hasTrash={false}
          pending={pending}
          error={error}
          onConfirm={() => disconnect(asked)}
        />
      )}
    </Section>
  );
}

function Connect({ address }: { address: string }) {
  const [app, setApp] = React.useState<AppName>("Claude");
  const { steps, hint, href } = HOW[app];

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast("Skopiowano adres");
    } catch {
      toast.error("Nie udało się skopiować adresu. Zaznacz go i skopiuj ręcznie.");
    }
  }

  return (
    <Section
      testId="connect-app-card"
      nr="03"
      title="Połącz aplikację"
      description="Zrobisz to raz, w przeglądarce, na swoim koncie Claude albo ChatGPT."
      meta={<Seg label="Aplikacja" value={app} options={[{ value: "Claude", label: "Claude" }, { value: "ChatGPT", label: "ChatGPT" }]} onChange={setApp} />}
    >
      <div className={`flex gap-2.5 px-7 pt-6 pb-5 ${LINE}`}>
        <Input readOnly aria-label={`Adres serwera ${APP_NAME}`} value={address} onFocus={(event) => event.target.select()} className="flex-1 border-black/10 font-mono text-[13px] shadow-xs" />
        <Button variant="outline" onClick={() => void copy()}>
          <Copy aria-hidden="true" />
          Kopiuj
        </Button>
      </div>
      <ol className="m-0 flex list-none flex-col gap-3.5 px-7 pt-0 pb-6">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-3 text-[13.5px] leading-5 text-[#3f3f46]">
            <span aria-hidden="true" className="grid size-[22px] flex-none place-items-center rounded-full bg-[#f4f4f5] font-mono text-[11px] text-foreground">
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <Foot text={hint}>
        <Button asChild variant="outline" className={BTN_S}>
          <a href={href} target="_blank" rel="noreferrer">
            Otwórz {app}
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        </Button>
      </Foot>
    </Section>
  );
}

function Limit({ plan, used, resetsOn }: Pick<Connections, "plan" | "used" | "resetsOn">) {
  const isFree = !isUnlimited(plan);
  return (
    <Section
      testId="connections-limit-card"
      nr="04"
      title="Limit"
      name={`Limit · plan ${planLabel[plan]}`}
      description="Liczą się wykonane prośby o zmianę. Czytanie i prośby, które nic nie zmieniły, się nie liczą."
      meta={`od nowa ${resetsOn}`}
    >
      <div className={`pt-6 ${LINE}`}>
        {isFree ? (
          <Used used={used} max={MONTHLY_CHANGES} what="zmian" warn={used >= MONTHLY_CHANGES} />
        ) : (
          <p className="m-0 px-7 pb-6">
            <b className="font-mono text-[30px] leading-[34px] font-semibold tracking-[-.03em] tabular-nums">{used}</b>
            <small className="ml-1.5 text-[13px] text-muted-foreground">{plPlural(used, "zmiana", "zmiany", "zmian").replace(/^\d+\s/, "")} w tym miesiącu, bez limitu</small>
          </p>
        )}
      </div>
      {isFree && used >= MONTHLY_CHANGES && (
        <p className={`m-0 px-7 py-[18px] text-[13px] leading-5 text-[#52525b] ${LINE}`}>
          <b className="font-medium text-foreground">Limit zmian się skończył.</b> Wróci {resetsOn}. Czytanie działa dalej, a zmiany możesz robić w {APP_NAME}.
        </p>
      )}
      <Foot text={isFree ? "W Pro zmiany są bez limitu" : "Dla bezpieczeństwa najwyżej 500 zmian dziennie"}>
        {isFree && (
          <Button asChild variant="outline" className={BTN_S}>
            <Link href="/ustawienia/plan">Plan i płatności</Link>
          </Button>
        )}
      </Foot>
    </Section>
  );
}

// address: null = only the desktop app can connect here
export function ConnectionsTab({ apps, address, changes, clock, ...limit }: Connections & { address: string | null; changes: ChangeView[]; clock: Pick<ChatClock, "timezone" | "today" | "clock"> }) {
  return (
    <>
      <Connected apps={apps} canConnect={address !== null} />
      {address && <Connect address={address} />}
      {address && <Limit {...limit} />}
      <RecentChanges changes={changes} clock={clock} by="apps" />
    </>
  );
}
