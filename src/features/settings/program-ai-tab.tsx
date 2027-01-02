"use client";

// The connections tab in the desktop app: the person's own AI and the data it may use. The texts about the data are a
// part of the consent: a change needs a new PROGRAM_CONSENT_VERSION.
import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/controls";
import { useConfirm } from "@/components/controls/use-confirm";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ChangeModule, ReadModule } from "@/features/assistant/sources";
import { changeProgramAccess } from "@/features/desktop-ai/connect-action";
import type { ProgramAccess, ProgramSettings } from "@/features/desktop-ai/load-desktop-ai";
import { CONNECT_FROM_SETTINGS } from "@/features/desktop-ai/program-host";
import { CLAUDE } from "@/features/desktop-ai/screens/ai-info";
import { AiTile } from "@/features/desktop-ai/screens/ai-tile";
import type { ConnectModule } from "@/features/mcp/consent";
import { disconnectApp } from "@/features/mcp/disconnect-action";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useAutosave } from "./autosave";
import { BTN_S, Foot, Row, RowError, Section } from "./section";

const AI = CLAUDE;
const FAILED = "Nie udało się rozłączyć. Spróbuj ponownie.";
const ROW = "grid grid-cols-[minmax(0,1fr)_88px_108px] items-center border-t border-black/[.07] px-7";

type Waiting = { current: Promise<unknown> };

function Ai({ access, savingRef }: { access: ProgramAccess | null; savingRef: Waiting }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function disconnect({ id }: ProgramAccess) {
    setError("");
    setPending(true);
    // A save of the modules on its way would open a new connection
    await savingRef.current;
    const result = await disconnectApp(id).catch(() => null);
    setPending(false);
    if (!result?.ok) return setError(result?.message ?? FAILED);
    setIsOpen(false);
    toast(`${AI.name} rozłączony`);
    router.refresh();
  }

  return (
    <Section testId="program-ai-card" nr="02" title="Twoje AI" description={`Odpowiada w Asystencie i pod „Zapytaj AI”. Działa na Twoim koncie, a ${APP_NAME} nie dolicza żadnych opłat.`} meta={access ? "1 połączone" : "nic nie połączone"}>
      <Row icon={<AiTile ai={AI} />} title={AI.name} description={access ? `Połączony przez ${AI.program} na tym komputerze, od ${access.since}` : `Niepołączony. Łączy się przez ${AI.program}, od 18 lat`}>
        {access ? (
          <Button variant="outline" className={BTN_S} aria-label={`Rozłącz ${AI.name}`} onClick={() => setIsOpen(true)}>
            Rozłącz
          </Button>
        ) : (
          <Button asChild variant="outline" className={BTN_S}>
            <Link href={CONNECT_FROM_SETTINGS} aria-label={`Połącz ${AI.name}`}>
              Połącz
            </Link>
          </Button>
        )}
      </Row>
      {access && (
        <ConfirmDialog
          open={isOpen}
          onOpenChange={(open) => {
            setError("");
            setIsOpen(open);
          }}
          title={`Rozłączyć ${AI.name}?`}
          description={`${APP_NAME} przestanie z niego korzystać. Rozmowy zostają na Twoim koncie, zrobione zmiany też, a Twoje konto ${AI.name} się nie zmienia. To, co już przeczytał, zostaje w firmie ${AI.company}. Przy następnym łączeniu wybierzesz dane od nowa.`}
          confirmLabel="Rozłącz"
          hasTrash={false}
          pending={pending}
          error={error}
          onConfirm={() => disconnect(access)}
        />
      )}
    </Section>
  );
}

type Choice = { read: ReadModule[]; change: ChangeModule[]; about: boolean };
const without = <T,>(list: T[], key: T) => list.filter((k) => k !== key);
const quoted = (modules: ConnectModule[]) => modules.map(({ label }) => `„${label}”`).join(", ");

function Access({ modules, asksAbout, access, savingRef }: { modules: ConnectModule[]; asksAbout: boolean; access: ProgramAccess; savingRef: Waiting }) {
  const { confirm, confirmDialog } = useConfirm();
  const [isEmpty, setIsEmpty] = useState(false);
  // The connection this screen shows; every save makes a new one
  const fromRef = useRef(access.id);
  useLayoutEffect(() => {
    fromRef.current = access.id;
  }, [access.id]);
  // agreed: the modules with health data agreed to here, on top of those open before
  const { value: { choice: value }, set, error } = useAutosave<{ choice: Choice & { agreed: ReadModule[] } }>({ choice: { read: access.read, change: access.change, about: access.about, agreed: [] } }, ({ choice }) => {
    const save = changeProgramAccess({ ...choice!, from: fromRef.current }).then((result) => {
      if (result.ok && result.id) fromRef.current = result.id;
      return result;
    });
    savingRef.current = save.catch(() => null);
    return save;
  });

  function pick(changed: Partial<Choice>) {
    const next = { read: value.read, change: value.change, about: value.about, ...changed };
    setIsEmpty(next.read.length === 0);
    if (next.read.length === 0) return;
    const isAgreed = (key: ReadModule) => value.read.includes(key) && (access.health.includes(key) || value.agreed.includes(key));
    const asked = modules.filter(({ key, health }) => health && next.read.includes(key) && !isAgreed(key));
    const kept = value.agreed.filter((key) => next.read.includes(key));
    if (asked.length === 0) return set({ choice: { ...next, agreed: kept } });
    confirm({
      title: "Udostępnić dane o zdrowiu?",
      description: `${asked.length === 1 ? "Moduł" : "Moduły"} ${quoted(asked)} ${asked.length === 1 ? "zawiera" : "zawierają"} dane o zdrowiu. AI będzie je czytać, gdy o nie zapytasz. Trafią do firmy, której AI połączysz w programie: OpenAI, Anthropic albo Google. Zgodę cofniesz tutaj, odznaczając moduł.`,
      confirmLabel: "Udostępnij",
      destructive: false,
      onConfirm: () => set({ choice: { ...next, agreed: [...kept, ...asked.map(({ key }) => key)] } }),
    });
  }

  return (
    <Section testId="program-access-card" nr="03" title="Dostęp do danych" description={`Jeden wybór dla każdego AI w programie. Przeczytane dane trafiają do firmy, której AI odpowiada, i obowiązują tam jej zasady: ${AI.company}.`}>
      <div role="group" aria-label="Moduły" className="[&_[data-state=checked]]:border-brand [&_[data-state=checked]]:bg-brand">
        <div aria-hidden="true" className={cn(ROW, "h-10 bg-[#fafafa]")}>
          <span />
          <span className="kk-12 text-center">Odczyt</span>
          <span className="kk-12 text-center">Modyfikacja</span>
        </div>
        {asksAbout && (
          <div className={cn(ROW, "min-h-12")}>
            <span className="py-2 text-sm leading-5 font-medium">O Tobie</span>
            <Checkbox className="justify-self-center" aria-label="O Tobie: odczyt" checked={value.about} onCheckedChange={() => pick({ about: !value.about })} />
          </div>
        )}
        {modules.map(({ key, label, text, health, closed }) => {
          const isRead = value.read.includes(key);
          const canChange = value.change.includes(key);
          return (
            <div key={key} className={cn(ROW, "min-h-12")}>
              <span className={cn("flex flex-wrap items-center gap-2 py-2 text-sm leading-5 font-medium", closed && "text-[#52525b]")}>
                {label}
                {health && <span className="rounded-[4px] border border-black/10 px-1.5 font-mono text-[11px] leading-4 font-normal text-[#52525b]">zdrowie</span>}
                {closed && <span className="basis-full text-[12.5px] leading-[18px] font-normal">{text}</span>}
              </span>
              {closed ? (
                <span className="col-span-2 justify-self-center text-[13px] text-[#52525b]">Zamknięte</span>
              ) : (
                <>
                  <Checkbox className="justify-self-center" aria-label={`${label}: odczyt`} checked={isRead} onCheckedChange={() => pick(isRead ? { read: without(value.read, key), change: without(value.change, key) } : { read: [...value.read, key], change: value.change })} />
                  <Checkbox className="justify-self-center" aria-label={`${label}: modyfikacja`} checked={canChange} onCheckedChange={() => pick(canChange ? { read: value.read, change: without(value.change, key) } : { read: isRead ? value.read : [...value.read, key], change: [...value.change, key] })} />
                </>
              )}
            </div>
          );
        })}
      </div>
      <RowError>{isEmpty ? `Zostaw co najmniej jeden moduł albo rozłącz ${AI.name}.` : error}</RowError>
      <Foot text="Haseł z sejfu i Stron nie widzi żadne AI" />
      {confirmDialog}
    </Section>
  );
}

export function ProgramAiTab({ modules, asksAbout, access }: ProgramSettings) {
  const savingRef = useRef<Promise<unknown>>(Promise.resolve());
  return (
    <>
      <Ai access={access} savingRef={savingRef} />
      {access && <Access modules={modules} asksAbout={asksAbout} access={access} savingRef={savingRef} />}
      <Section testId="other-apps-card" title={`${APP_NAME} w innych aplikacjach`} description="Gdy pytasz o swój plan na stronie Claude albo ChatGPT, nie w programie.">
        <Row title="Połączone aplikacje" description="Mają osobny dostęp i osobne rozłączanie">
          <Button asChild variant="outline" className={BTN_S}>
            <Link href="?widok=aplikacje">Zobacz</Link>
          </Button>
        </Row>
      </Section>
    </>
  );
}
