"use client";

// The texts are a part of the consent: a change needs a new MCP_CONSENT_VERSION
import { Check, ChevronDown, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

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

const ROW = "grid grid-cols-[minmax(0,1fr)_76px_108px] items-center border-t border-black/[.07] pt-[9px] pb-2.5 pl-4";

function Disclosure({ isOpen, controls, onToggle, children }: { isOpen: boolean; controls: string; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={isOpen} aria-controls={controls} className={cn(LINK, "ml-1.5 inline-flex items-center gap-1 whitespace-nowrap")} onClick={onToggle}>
      {children}
      <ChevronDown aria-hidden="true" className={cn("size-[13px] transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} />
    </button>
  );
}

type Props = { id: string; app: App; email: string; modules: ConnectModule[]; isFree: boolean };

export function ConnectForm({ id, app, email, modules, isFree }: Props) {
  const [read, setRead] = useState<ReadModule[]>([]);
  const [change, setChange] = useState<ReadModule[]>([]);
  const [agreed, setAgreed] = useState(false);
  // "Połącz" was pressed without the consent
  const [isAsked, setAsked] = useState(false);
  const [isInfoOpen, setInfoOpen] = useState(false);
  const [isListOpen, setListOpen] = useState(false);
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

  // The consent covers the ticked modules, so one more needs it again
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
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (read.length === 0) return;
        if (health.length > 0 && !agreed) return setAsked(true);
        run(() => approveConnection({ id, read, change, health: agreed }));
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
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex items-baseline gap-2.5">
            <h2 id="connect-modules" className="m-0 font-[family-name:var(--font-heading)] text-lg leading-6 font-medium tracking-[-.01em]">
              Co udostępniasz
            </h2>
            <span className="text-[13px] text-[#52525b]">
              {read.length} z {open.length} modułów
            </span>
          </div>
          <button type="button" className={LINK} onClick={toggleAll}>
            {isAll ? "Odznacz wszystko" : "Zaznacz cały odczyt"}
          </button>
        </div>
        <div role="group" aria-labelledby="connect-modules" className="rounded-lg border border-black/[.07]">
          <div aria-hidden="true" className={cn(ROW, "border-t-0 py-2.5")}>
            <span className="kk-12">Moduł</span>
            <span className="kk-12 text-center">Odczyt</span>
            <span className="kk-12 text-center">Modyfikacja</span>
          </div>
          {modules.map(({ key, label, text, health, closed }) => (
            <div key={key} className={ROW}>
              <div>
                <span className={cn("flex items-center gap-2 text-sm leading-5 font-medium", closed && "text-[#52525b]")}>
                  {label}
                  {health && <span className="kk-12 inline-flex h-[18px] items-center rounded-[4px] border border-black/10 px-1.5 text-[10px] text-[#52525b]">zdrowie</span>}
                </span>
                <p id={`connect-${key}`} className="m-0 mt-px text-[13px] leading-[18px] text-[#52525b]">
                  {text}
                </p>
              </div>
              {closed ? (
                <span className="col-span-2 justify-self-center text-[13px] text-[#52525b]">Zamknięte</span>
              ) : (
                <>
                  <Checkbox className="justify-self-center" aria-label={`${label}: odczyt`} aria-describedby={`connect-${key}`} checked={read.includes(key)} onCheckedChange={(v) => toggleRead(key, v === true)} />
                  <Checkbox className="justify-self-center" aria-label={`${label}: modyfikacja`} aria-describedby={`connect-${key}`} checked={change.includes(key)} onCheckedChange={(v) => toggleChange(key, v === true)} />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      {/* Stays in view while the list scrolls. The fade says there is more of it; at the end it covers only the gap. */}
      <div className="sticky bottom-0 flex flex-col gap-3.5 border-t border-black/[.07] bg-white pt-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:mb-px before:h-6 before:bg-linear-to-b before:from-white/0 before:to-white [@media(max-height:640px)]:static [@media(max-height:640px)]:before:hidden">
        <div className="flex flex-col gap-2 text-[13px] leading-[18px]">
          <p className="m-0">
            Zaznaczone dane oraz Twój e-mail, imię i zdjęcie trafią do firmy <b className="font-medium">{app.company}</b>.
            <Disclosure isOpen={isInfoOpen} controls="connect-info" onToggle={() => setInfoOpen(!isInfoOpen)}>
              Co to znaczy?
            </Disclosure>
          </p>
          <ul id="connect-info" hidden={!isInfoOpen} className="m-0 list-disc space-y-1 pl-[18px] text-[#52525b]">
            <li>Dane będą podlegać zasadom firmy {app.company}.</li>
            <li>{app.name} nie zobaczy Haseł i Stron.</li>
            <li>Usunięcie potwierdzasz w rozmowie, a zmiany cofniesz przez 30 dni.</li>
            {isFree && <li>Plan Free ma 25 zmian w miesiącu.</li>}
            <li>Zgodę cofniesz, rozłączając {app.name} w Ustawieniach.</li>
          </ul>
        </div>
        {health.length > 0 && (
          <ConsentBox
            label={`Zgadzam się, żeby ${APP_NAME} przekazywał firmie ${app.company} moje dane o zdrowiu z zaznaczonych modułów.`}
            className="text-[13px] leading-[18px]"
            checked={agreed}
            onChange={setAgreed}
            error={isAsked && !agreed && "Zaznacz zgodę albo odznacz moduły ze znakiem „zdrowie”."}
          >
            <Disclosure isOpen={isListOpen} controls="connect-health" onToggle={() => setListOpen(!isListOpen)}>
              {isListOpen ? "Ukryj moduły" : "Pokaż moduły"}
            </Disclosure>
            <p id="connect-health" hidden={!isListOpen} className="m-0 mt-2 text-[#52525b]">
              {health.map(({ label }) => label).join(", ")}
            </p>
          </ConsentBox>
        )}
        {error && <FieldError>{error}</FieldError>}
        <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-2.5">
          <Button type="submit" className={BTN_L} disabled={pending || read.length === 0}>
            Połącz
          </Button>
          <Button type="button" variant="outline" className={BTN_WHITE} disabled={pending} onClick={() => run(() => denyConnection(id))}>
            Anuluj
          </Button>
        </div>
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
