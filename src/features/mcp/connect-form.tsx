"use client";

// The texts are a part of the consent: a change needs a new MCP_CONSENT_VERSION
import { Check, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";

import { useAuthScene } from "@/components/auth/auth-frame";
import { BTN_L, BTN_WHITE, FieldError, Head, HeadIcon, LINK } from "@/components/auth/parts";
import { connectScene, notConnectedScene } from "@/components/auth/scenes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConsentBox } from "@/features/assistant/consent-box";
import type { ReadModule } from "@/features/assistant/sources";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { approveConnection, denyConnection, type ConnectResult } from "./connect-actions";
import type { App } from "./connect-path";
import type { ConnectModule } from "./consent";

const ROW = "grid grid-cols-[minmax(0,1fr)_72px_72px] items-center border-t border-black/[.07] pt-1 pb-[5px] pl-3.5";
const NOTE = "m-0 text-[12.5px] leading-[17px] text-[#52525b] [&_b]:font-medium [&_b]:text-foreground";

type Props = { id: string; app: App; email: string; modules: ConnectModule[]; isFree: boolean };

export function ConnectForm({ id, app, email, modules, isFree }: Props) {
  const [read, setRead] = useState<ReadModule[]>([]);
  const [change, setChange] = useState<ReadModule[]>([]);
  const [agreed, setAgreed] = useState(false);
  // "Połącz" was pressed without the consent
  const [isAsked, setAsked] = useState(false);
  const [error, setError] = useState("");
  // Until the browser leaves for the app
  const [leaving, setLeaving] = useState(false);
  const [sending, startTransition] = useTransition();
  const pending = sending || leaving;
  useAuthScene(connectScene(app.name, read.length));

  const open = modules.filter(({ closed }) => !closed).map(({ key }) => key);
  const isAll = open.every((key) => read.includes(key));
  const isHealth = (key: ReadModule) => modules.some((m) => m.key === key && m.health);
  const health = modules.filter((m) => m.health && read.includes(m.key));

  // The consent names the modules, so one more needs it again
  function choose(next: ReadModule[]) {
    if (next.some((key) => isHealth(key) && !read.includes(key))) {
      setAgreed(false);
      setAsked(false);
    }
    setRead(next);
  }

  function toggleRead(key: ReadModule, on: boolean) {
    choose(on ? [...read, key] : read.filter((k) => k !== key));
    if (!on) setChange((list) => list.filter((k) => k !== key));
  }
  function toggleChange(key: ReadModule, on: boolean) {
    setChange((list) => (on ? [...list, key] : list.filter((k) => k !== key)));
    if (on && !read.includes(key)) choose([...read, key]);
  }
  function toggleAll() {
    choose(isAll ? [] : open);
    if (isAll) setChange([]);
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
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (read.length === 0) return;
        if (health.length > 0 && !agreed) return setAsked(true);
        run(() => approveConnection({ id, read, change, health: agreed }));
      }}
    >
      <div className="-mb-1">
        <Head name="połączenie" meta={app.name} title={`Połącz ${app.name} z ${APP_NAME}`}>
          Zaznacz, co {app.name} może czytać, a co też zmieniać.
        </Head>
      </div>
      <dl className="m-0 grid grid-cols-[auto_auto_minmax(0,1fr)] rounded-lg border border-black/[.07]">
        {[
          ["Prosi", app.name],
          ["Wrócisz do", app.host],
          ["Twoje konto", email],
        ].map(([label, value], i) => (
          <div key={label} className={cn("flex min-w-0 flex-col gap-0.5 px-3.5 py-2", i > 0 && "border-l border-black/[.07]")}>
            <dt className="kk-12">{label}</dt>
            <dd className="m-0 text-[13.5px] leading-[18px] font-medium [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <div role="group" aria-label="Moduły" className="rounded-lg border border-black/[.07]">
        <div className={cn(ROW, "border-t-0 py-2")}>
          <button type="button" className={cn(LINK, "justify-self-start leading-5")} onClick={toggleAll}>
            {isAll ? "Odznacz wszystko" : "Zaznacz całe czytanie"}
          </button>
          <span aria-hidden="true" className="kk-12 text-center">
            Czyta
          </span>
          <span aria-hidden="true" className="kk-12 text-center">
            Zmienia
          </span>
        </div>
        {modules.map(({ key, label, text, health, closed }) => (
          <div key={key} className={ROW}>
            <div>
              <span className={cn("flex items-center gap-2 text-[13.5px] leading-[18px] font-medium", closed && "text-[#52525b]")}>
                {label}
                {health && <span className="kk-12 inline-flex h-4 items-center rounded-[4px] border border-black/10 px-[5px] text-[10px] text-[#52525b]">zdrowie</span>}
              </span>
              <p id={`connect-${key}`} className="m-0 text-[12.5px] leading-[17px] text-[#52525b]">
                {text}
              </p>
            </div>
            {closed ? (
              <span className="col-span-2 justify-self-center text-[12.5px] text-[#52525b]">Zamknięte</span>
            ) : (
              <>
                <Checkbox className="justify-self-center" aria-label={`${label}: czyta`} aria-describedby={`connect-${key}`} checked={read.includes(key)} onCheckedChange={(v) => toggleRead(key, v === true)} />
                <Checkbox className="justify-self-center" aria-label={`${label}: zmienia`} aria-describedby={`connect-${key}`} checked={change.includes(key)} onCheckedChange={(v) => toggleChange(key, v === true)} />
              </>
            )}
          </div>
        ))}
      </div>
      {health.length > 0 && (
        <ConsentBox
          label={`Zgadzam się, żeby ${APP_NAME} przekazywał firmie ${app.company} moje dane o zdrowiu z modułów: ${health.map(({ label }) => label).join(", ")}.`}
          className="text-[13px] leading-[18px]"
          checked={agreed}
          onChange={setAgreed}
          error={isAsked && !agreed && "Zaznacz zgodę albo odznacz moduły ze znakiem „zdrowie”."}
        />
      )}
      <p className={NOTE}>
        Zaznaczone dane trafią do firmy <b>{app.company}</b> i będą podlegać jej zasadom. Dostanie też Twój e-mail oraz imię i zdjęcie z konta. Haseł i Stron nie zobaczy. Usunięcie potwierdzasz w rozmowie, a zmiany cofniesz przez 30 dni.
        {isFree && " Plan Free ma 25 zmian w miesiącu."} Zgodę cofniesz, rozłączając {app.name} w Ustawieniach.
      </p>
      {error && <FieldError>{error}</FieldError>}
      <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-2.5">
        <Button type="submit" className={BTN_L} disabled={pending || read.length === 0}>
          Połącz
        </Button>
        <Button type="button" variant="outline" className={BTN_WHITE} disabled={pending} onClick={() => run(() => denyConnection(id))}>
          Anuluj
        </Button>
      </div>
    </form>
  );
}

// Supabase lets an app in again without asking. The click is needed: anyone can send a link that starts it.
export function AlreadyConnected({ app, address }: { app: App; address: string }) {
  useAuthScene(connectScene(app.name, 8));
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
