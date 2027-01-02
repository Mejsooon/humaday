"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, ListChecks } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AnswerBody } from "@/features/assistant/answer-body";
import { ChangeCard } from "@/features/assistant/change-card";
import type { ChangeView } from "@/features/assistant/changes/change-store";
import type { ChatMessage } from "@/features/assistant/chat-core";
import type { ShownMemory } from "@/features/assistant/returns/note-saves";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { SOURCES } from "@/features/assistant/sources";
import { currentText } from "@/features/assistant/step-lines";
import type { AssistantChat } from "@/features/assistant/use-assistant-chat";
import type { AiBridge, AiTrouble } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { CONNECT_HREF } from "../program-host";
import type { AiInfo } from "./ai-info";
import { AiTile } from "./ai-tile";
import { MemoryOfferCard } from "./memory-offer-card";

const THINKING = "Myślę nad odpowiedzią";
const SIGNING_IN = "Czekam na logowanie w przeglądarce";
export const PILL = "min-h-[30px] max-w-full cursor-pointer rounded-full border border-input bg-white px-3 py-1 text-left text-[13px] leading-5 text-[#3f3f46] outline-none hover:bg-[#f6f6f4] focus-visible:shadow-focus";

const StepLine = ({ ai, children }: { ai: AiInfo; children: string }) => (
  <ul aria-label={`Co robi ${ai.name}`} className="m-0 list-none p-0 text-[13px] leading-5">
    <li className="flex min-h-[26px] items-center gap-2">
      <i aria-hidden="true" className="mx-[3px] size-[7px] flex-none rounded-full bg-brand" />
      <span className="animate-[assistant-reading_1.6s_linear_infinite] bg-[linear-gradient(90deg,#71717a_0%,#71717a_40%,#18181b_50%,#71717a_60%,#71717a_100%)] bg-[length:200%_100%] bg-clip-text text-transparent motion-reduce:animate-none motion-reduce:bg-none motion-reduce:text-foreground">
        {children}
      </span>
    </li>
  </ul>
);

function ReadData({ message }: { message: ChatMessage }) {
  const [open, setOpen] = useState(false);
  const counts = new Map(message.details?.counts);
  // message.sources also has what the history was made of, for the consent
  const sources = [...counts.keys()];
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-col">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-1 inline-flex min-h-[26px] max-w-full cursor-pointer items-center gap-1.5 self-start rounded-md border-0 bg-transparent pr-1.5 pl-1 text-left text-[12.5px] leading-5 text-muted-foreground outline-none hover:bg-black/[.04] hover:text-foreground focus-visible:shadow-focus">
        <ListChecks size={13} aria-hidden="true" className="flex-none" />
        {`Odczytane dane: ${sources.map((source) => SOURCES[source].short).join(", ")}`}
        <ChevronRight size={12} aria-hidden="true" className={cn("flex-none transition-transform duration-[260ms] ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none", open && "rotate-90")} />
      </button>
      <div className={cn("grid transition-[grid-template-rows,opacity,visibility] duration-[260ms] ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none", open ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0")}>
        <div className="min-h-0 overflow-hidden">
          <ul aria-label="Odczytane dane" className="m-0 flex list-none flex-col gap-0.5 py-2 pr-0 pl-[19px] text-[12.5px] leading-5 text-[#3f3f46]">
            {sources.map((source) => (
              <li key={source} className="flex items-center gap-2">
                <i aria-hidden="true" className="size-[7px] rounded-[2px]" style={{ background: SOURCES[source].color }} />
                {SOURCES[source].short}
                {counts.get(source) && <span className="text-muted-foreground">{counts.get(source)}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// null = the answer broke off and nobody knows why, for example after a reload in the middle
function troubleTexts(trouble: AiTrouble | null, { name, program }: AiInfo): { title: string; text: string } {
  switch (trouble) {
    case "limit":
      return { title: `Twój limit w ${name} się skończył`, text: `${name} odpowie, gdy limit się odnowi. Termin sprawdzisz na swoim koncie ${name}. Reszta Humaday działa bez zmian.` };
    case "signed-out":
      return { title: `${name} jest wylogowany`, text: "Zaloguj się jeszcze raz, a odpowiedź pojawi się tutaj. Rozmowy i dostęp do danych zostają bez zmian." };
    case "offline":
      return { title: "Brak internetu", text: "Twoje pytanie zostało. Spróbuj ponownie, gdy wróci sieć." };
    case "missing":
      return { title: `Nie widzę ${program} na tym komputerze`, text: `Humaday łączy się przez niego z ${name}. Zainstaluj go, a potem wróć do tej rozmowy.` };
    default:
      return { title: `${name} nie dokończył odpowiedzi`, text: "Twoje pytanie zostało. Spróbuj ponownie." };
  }
}

function TroubleBox({ message, ai, bridge, canAsk, filesGone, onRetry }: { message: ChatMessage; ai: AiInfo; bridge: AiBridge; canAsk: boolean; filesGone: boolean; onRetry: () => void }) {
  const [trouble, setTrouble] = useState<AiTrouble | null>(message.trouble ?? null);
  const [signingIn, setSigningIn] = useState(false);
  // The question belongs to this conversation: after leaving it the sign-in must not repeat another one
  const visit = useRef(0);
  useEffect(
    () => () => {
      visit.current++;
      setSigningIn(false);
    },
    [],
  );

  async function signIn() {
    const started = visit.current;
    setSigningIn(true);
    const state = await bridge.signIn(ai.key).catch(() => "failed" as const);
    if (visit.current !== started) return;
    setSigningIn(false);
    if (state === "ready") return onRetry();
    setTrouble(state);
    if (state === "signed-out") toast.error("Nie udało się zalogować. Spróbuj ponownie.");
  }

  if (signingIn) return <StepLine ai={ai}>{SIGNING_IN}</StepLine>;
  const { title, text } = troubleTexts(trouble, ai);
  return (
    <div role="alert" className="mt-1 rounded-[10px] border border-[#f0cfc9] bg-[#fef8f6] px-4 py-3.5">
      <b className="block text-[14.5px] leading-[21px] font-medium">{title}</b>
      <p className="mt-0.5 mb-3 text-[13.5px] leading-5 text-[#52525b]">{filesGone ? "Plików już tu nie ma. Dodaj je ponownie w nowym pytaniu." : text}</p>
      <div className="flex flex-wrap gap-2">
        {trouble === "signed-out" && (
          <Button type="button" size="sm" disabled={!canAsk} onClick={() => void signIn()}>
            Zaloguj ponownie
          </Button>
        )}
        {trouble === "missing" && (
          <Button asChild size="sm">
            <Link href={CONNECT_HREF}>{`Połącz ${ai.name}`}</Link>
          </Button>
        )}
        {trouble !== "signed-out" && !filesGone && (
          <Button type="button" size="sm" variant="outline" className="bg-white" disabled={!canAsk} onClick={onRetry}>
            Spróbuj ponownie
          </Button>
        )}
      </div>
    </div>
  );
}

export function ProgramMessage({ message, changes, memory, focusField, ai, bridge, chat, clock, isLast, canAsk, filesGone, onRetry, children }: { message: ChatMessage; changes: ChangeView[]; memory: ShownMemory | undefined; focusField: () => void; ai: AiInfo; bridge: AiBridge; chat: AssistantChat; clock: ChatClock; isLast: boolean; canAsk: boolean; filesGone: boolean; onRetry: () => void; children?: ReactNode }) {
  const { text, status } = message;
  const isWriting = status === "pending";
  const step = currentText(message.steps);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2 text-[13px] leading-5 font-medium text-[#3f3f46]">
        <AiTile ai={ai} small />
        {ai.name}
      </div>
      {text && (
        <div className={cn("[&_p]:text-pretty", isWriting && !step && "[&>div>:last-child:is(p)]:after:animate-[assistant-recording_1.1s_step-end_infinite] [&>div>:last-child:is(p)]:after:ml-0.5 [&>div>:last-child:is(p)]:after:inline-block [&>div>:last-child:is(p)]:after:h-[15px] [&>div>:last-child:is(p)]:after:w-[7px] [&>div>:last-child:is(p)]:after:rounded-[1.5px] [&>div>:last-child:is(p)]:after:bg-brand [&>div>:last-child:is(p)]:after:align-[-2px] [&>div>:last-child:is(p)]:after:content-[''] motion-reduce:[&>div>:last-child:is(p)]:after:animate-none")}>
          <AnswerBody text={text} citations={message.details?.citations ?? {}} open={isWriting} />
        </div>
      )}
      {isWriting && (step || !text) && <StepLine ai={ai}>{step || THINKING}</StepLine>}
      {children}
      {status === "stopped" && !text && <p className="m-0 text-muted-foreground">Odpowiedź zatrzymana.</p>}
      {!isWriting && changes.map((change) => <ChangeCard key={change.id} change={change} above={text} chat={chat} clock={clock} inProgram />)}
      {status === "done" && message.offer && <MemoryOfferCard messageId={message.id} text={message.offer} memory={memory} chat={chat} onRefused={focusField} />}
      {message.unsaved && text && (
        <p role="alert" className="m-0 text-[12.5px] leading-[18px] text-[#7a271a]">
          Nie udało się zapisać tej odpowiedzi. Zniknie po zamknięciu rozmowy, więc skopiuj, co chcesz zachować.
        </p>
      )}
      {status === "error" && isLast && <TroubleBox message={message} ai={ai} bridge={bridge} canAsk={canAsk} filesGone={filesGone} onRetry={onRetry} />}
      {!isWriting && <ReadData message={message} />}
    </div>
  );
}
