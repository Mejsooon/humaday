"use client";

// The texts are a part of the consent: a change needs a new MCP_CONSENT_VERSION
import { Check, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

import { useAuthScene } from "@/components/auth/auth-frame";
import { BTN_L, BTN_WHITE, FieldError, Head, HeadIcon } from "@/components/auth/parts";
import { connectScene, notConnectedScene } from "@/components/auth/scenes";
import { Button } from "@/components/ui/button";
import type { ReadModule } from "@/features/assistant/sources";
import { MONTHLY_CHANGES } from "@/features/plan/limits";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { approveConnection, denyConnection, type ConnectResult } from "./connect-actions";
import type { App } from "./connect-path";
import type { ConnectModule } from "./consent";
import { AboutPersonBox, addsHealth, ConsentFooter, DataInfo, HealthConsent, ModuleTable, pickedHealth, type Choice } from "./module-access";

type Props = { id: string; app: App; email: string; modules: ConnectModule[]; asksAbout: boolean; isFree: boolean };

export function ConnectForm({ id, app, email, modules, asksAbout, isFree }: Props) {
  const [read, setRead] = useState<ReadModule[]>([]);
  const [change, setChange] = useState<ReadModule[]>([]);
  const [about, setAbout] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // "Połącz" was pressed without the consent
  const [isAsked, setAsked] = useState(false);
  const [error, setError] = useState("");
  // Until the browser leaves for the app
  const [leaving, setLeaving] = useState(false);
  const [sending, startTransition] = useTransition();
  const pending = sending || leaving;
  useAuthScene(connectScene(app.name, read.length));

  const health = pickedHealth(modules, read);

  function choose(next: Choice) {
    if (addsHealth(modules, read, next.read)) {
      setAgreed(false);
      setAsked(false);
    }
    setRead(next.read);
    setChange(next.change);
  }

  function run(send: () => Promise<ConnectResult>) {
    if (pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await send();
        if (!result.ok) return setError(result.message);
        setLeaving(true);
        window.location.assign(result.address);
      } catch (e) {
        unstable_rethrow(e);
        setError("Nie udało się połączyć. Spróbuj ponownie.");
      }
    });
  }

  return (
    <form
      data-wide=""
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (read.length === 0) return;
        if (health.length > 0 && !agreed) return setAsked(true);
        run(() => approveConnection({ id, read, change, health: agreed, about }));
      }}
    >
      <div className="flex flex-col gap-4">
        <Head name="połączenie" meta={app.name} title={`Połącz ${app.name} z ${APP_NAME}`}>
          Ty wybierasz, które dane {app.name} zobaczy, a które będzie mógł też zmieniać.
        </Head>
        <dl className="m-0 grid grid-cols-[auto_auto_minmax(0,1fr)] rounded-lg border border-black/[.07]">
          {[
            ["Prosi", app.name],
            ["Wrócisz do", app.host],
            ["Twoje konto", email],
          ].map(([label, value], i) => (
            <div key={label} className={cn("flex min-w-0 flex-col gap-1 py-3 pr-5 pl-4", i > 0 && "border-l border-black/[.07]")}>
              <dt className="kk-12">{label}</dt>
              <dd className="m-0 text-sm leading-5 font-medium [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {asksAbout && <AboutPersonBox checked={about} onChange={setAbout} />}
      <ModuleTable modules={modules} read={read} change={change} onChange={choose} />
      <ConsentFooter className="[@media(max-height:640px)]:static [@media(max-height:640px)]:before:hidden">
        <DataInfo
          className="ml-1.5"
          text={
            <>
              Zaznaczone dane oraz Twój e-mail, imię i zdjęcie trafią do firmy <b className="font-medium">{app.company}</b>.
            </>
          }
        >
          <li>Dane będą podlegać zasadom firmy {app.company}.</li>
          <li>{app.name} nie zobaczy Haseł i Stron.</li>
          <li>Usunięcie potwierdzasz w rozmowie, a zmiany cofniesz przez 30 dni.</li>
          {isFree && <li>Plan Free ma {MONTHLY_CHANGES} zmian w miesiącu.</li>}
          <li>Zgodę cofniesz, rozłączając {app.name} w Ustawieniach.</li>
        </DataInfo>
        <HealthConsent label={`Zgadzam się, żeby ${APP_NAME} przekazywał firmie ${app.company} moje dane o zdrowiu z zaznaczonych modułów.`} health={health} agreed={agreed} onChange={setAgreed} isAsked={isAsked} />
        {error && <FieldError>{error}</FieldError>}
        <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-2.5">
          <Button type="submit" className={BTN_L} disabled={pending || read.length === 0}>
            Połącz
          </Button>
          <Button type="button" variant="outline" className={BTN_WHITE} disabled={pending} onClick={() => run(() => denyConnection(id))}>
            Anuluj
          </Button>
        </div>
      </ConsentFooter>
    </form>
  );
}

// Supabase lets an app in again without asking. The click is needed: anyone can send a link that starts it.
export function AlreadyConnected({ app, address }: { app: App; address: string }) {
  useAuthScene(connectScene(app.name, 0, true));
  return (
    <div className="flex flex-col gap-4">
      <HeadIcon tone="ok">
        <Check aria-hidden="true" />
      </HeadIcon>
      <Head name="połączenie" meta={app.name} title={`${app.name} jest już połączony`}>
        Moduły zostają takie, jak przy ostatnim łączeniu. Żeby je zmienić, najpierw rozłącz {app.name} w Ustawieniach.
      </Head>
      <Button asChild className={BTN_L}>
        <a href={address}>Wróć do {app.name}</a>
      </Button>
    </div>
  );
}

// host: where an app that is not let in wanted to go back; null = the request itself is no longer valid
export function NotConnected({ host }: { host: string | null }) {
  useAuthScene(notConnectedScene());
  return (
    <div className="flex flex-col gap-4">
      <HeadIcon tone="warn">
        <TriangleAlert aria-hidden="true" />
      </HeadIcon>
      {host === null ? (
        <Head name="połączenie" meta="prośba wygasła" title="Zacznij łączenie jeszcze raz">
          Ta prośba o połączenie jest już nieważna. Wróć do aplikacji, w której zaczęło się łączenie, i kliknij „Połącz” przy {APP_NAME}.
        </Head>
      ) : (
        <Head name="połączenie" meta="zatrzymane" title="Tej aplikacji nie połączysz">
          Po połączeniu dane trafiłyby pod adres <b className="[overflow-wrap:anywhere]">{host}</b>, a {APP_NAME} łączy się tylko z Claude i ChatGPT. Jeśli ktoś przysłał Ci ten link, nie korzystaj z&nbsp;niego.
        </Head>
      )}
      <Button asChild className={BTN_L}>
        <Link href="/dzis">Przejdź do {APP_NAME}</Link>
      </Button>
    </div>
  );
}
