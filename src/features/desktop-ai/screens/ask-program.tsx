"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AskBubble, type Opened } from "@/features/assistant/ask/ask-bubble";
import { FOOT, Note } from "@/features/assistant/ask/ask-in-claude";
import { suggestionsFor } from "@/features/assistant/ask/suggestions";
import { usePlaceChat } from "@/features/assistant/ask/use-place-chat";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { MAX_QUESTION_CHARS } from "@/features/assistant/instructions";
import type { ConversationSummary } from "@/features/assistant/load-conversations";
import { currentText } from "@/features/assistant/step-lines";
import { useAssistantChat } from "@/features/assistant/use-assistant-chat";
import type { AiBridge } from "@/lib/desktop";
import { CONNECT_HREF, NO_USAGE, PROGRAM_HOME, programHost } from "../program-host";
import { CLAUDE } from "./ai-info";
import { AiTile } from "./ai-tile";
import { NoInternet, useInternet } from "./no-internet";
import { PILL } from "./program-message";
import { ProgramMessages } from "./program-messages";
import { useAiBridge } from "./use-ai-bridge";

export type AskProgramData = { connected: boolean; clock: ChatClock };
type Props = { data: AskProgramData; opened: Opened | null; onClose: () => void; onChange: () => void };

const AI = CLAUDE;
const NOTE_HEIGHT = 216;
// The list is only in Asystent
const NO_ENTRIES: ConversationSummary[] = [];
const ROUND = "grid size-[30px] flex-none cursor-pointer place-items-center rounded-full border border-primary-border bg-primary p-0 text-primary-foreground outline-none focus-visible:shadow-focus";

// "Zapytaj AI" in the desktop app: the AI of the person answers in the bubble, and the conversation stays in Asystent
export function AskProgram(props: Props) {
  const bridge = useAiBridge();
  // Disconnected in another window since this page was read
  const [isLost, setIsLost] = useState(false);
  const { data, opened, onClose } = props;
  if (bridge && data.connected && !isLost) return <Session {...props} bridge={bridge} onLost={() => setIsLost(true)} />;
  if (!opened) return null;
  return (
    <AskBubble opened={opened} height={NOTE_HEIGHT} onClose={onClose}>
      <Note title="Najpierw połącz AI" text="Wtedy odpowie na pytania o Twój plan i zmieni go na Twoją prośbę. Zrobisz to raz i wybierzesz, jakie dane czyta i zmienia." />
      <div className={FOOT}>
        <Button asChild>
          <Link href={CONNECT_HREF}>Połącz AI</Link>
        </Button>
      </div>
    </AskBubble>
  );
}

// One chat for the whole time the mode is on
function Session({ data: { clock }, opened, onClose, onChange, bridge, onLost }: Props & { bridge: AiBridge; onLost: () => void }) {
  const chat = useAssistantChat({
    conversations: NO_ENTRIES,
    usage: NO_USAGE,
    today: clock.today,
    routed: false,
    onChange,
    makeHost: (refresh) => programHost({ bridge, ai: AI, refresh, openConnect: onLost, address: null, showError: (text) => void toast.error(text), showNote: (text) => void toast(text) }),
  });
  const { openId, running, draft, stop, getState } = chat;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const internet = useInternet();
  const key = opened?.key ?? null;
  const { askedFrom, askFrom } = usePlaceChat(chat, key, fieldRef);
  // Leaving the place ends its answer, so that nothing changes the plan out of sight. Opened in Asystent, it goes on there.
  const goesOnRef = useRef(false);
  useEffect(() => {
    goesOnRef.current = false;
    return () => {
      if (!goesOnRef.current && getState().running) stop();
    };
  }, [key, stop, getState]);
  if (!opened) return null;

  // Another place's first question is still on its way and is not this place's conversation
  const shown = askedFrom !== null && askedFrom !== key ? null : chat.conversation;
  const isLoading = openId !== null && !shown;
  const canAsk = !internet.isOffline && !running && !isLoading;
  const length = draft.text.trim().length;
  const canSend = canAsk && length > 0 && length <= MAX_QUESTION_CHARS;
  const isAnswering = running !== null && shown?.messages.at(-1)?.status === "pending";
  const focusField = () => fieldRef.current?.focus();
  const last = shown?.messages.at(-1);

  function send(suggestion?: string) {
    askFrom();
    chat.send(suggestion, opened!.about);
    focusField();
  }

  return (
    <AskBubble opened={opened} onClose={onClose}>
      <span role="status" className="sr-only">
        {chat.announcement || (last?.status === "pending" ? currentText(last.steps) : "")}
      </span>
      {shown ? (
        <ProgramMessages
          conversation={shown}
          chat={chat}
          clock={clock}
          bridge={bridge}
          canAsk={canAsk}
          focusField={focusField}
          inBubble
        />
      ) : isLoading ? (
        <div className="flex flex-col items-start gap-3 p-3.5 text-sm text-muted-foreground">
          <p role={chat.loadFailed ? "alert" : "status"} className="m-0">
            {chat.loadFailed ? "Nie udało się wczytać rozmowy." : "Wczytuję rozmowę…"}
          </p>
          {chat.loadFailed && (
            <Button type="button" variant="outline" size="sm" onClick={chat.reload}>
              Spróbuj ponownie
            </Button>
          )}
        </div>
      ) : (
        <div role="group" aria-label="Podpowiedzi" className="flex flex-wrap gap-1.5 p-3.5">
          {suggestionsFor(opened.kind).map((text) => (
            <button key={text} type="button" disabled={!canAsk} onClick={() => send(text)} className={`${PILL} disabled:cursor-default disabled:opacity-60`}>
              {text}
            </button>
          ))}
        </div>
      )}
      {internet.isOffline && <NoInternet check={internet.check} className="mx-2.5 mb-2 flex-none" />}
      <div className="mx-2.5 flex flex-none flex-col rounded-xl border border-input shadow-[0_1px_2px_rgba(0,0,0,.05)] focus-within:border-[#a1a1aa] focus-within:shadow-[0_0_0_3px_rgba(24,24,27,.06)]">
        <Textarea
          ref={fieldRef}
          rows={2}
          aria-label="Pytanie albo prośba"
          aria-invalid={length > MAX_QUESTION_CHARS || undefined}
          placeholder="Zapytaj albo poproś o zmianę"
          value={draft.text}
          onChange={(e) => chat.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (canSend) send();
          }}
          className="max-h-[120px] min-h-12 resize-none rounded-xl border-0 px-3 pt-2.5 pb-0.5 text-sm leading-5 shadow-none focus-visible:ring-0 aria-invalid:ring-0 md:text-sm"
        />
        <div className="flex items-center gap-1.5 pt-1 pr-1.5 pb-1.5 pl-2.5">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] leading-[18px] font-medium text-[#3f3f46]">
            <AiTile ai={AI} small />
            {AI.name}
          </span>
          <span className="flex-1" />
          {length > MAX_QUESTION_CHARS && <span role="status" className="text-xs font-medium text-destructive-foreground tabular-nums">{`${length} / ${MAX_QUESTION_CHARS} znaków`}</span>}
          {isAnswering ? (
            <button
              type="button"
              aria-label="Zatrzymaj odpowiedź"
              title="Zatrzymaj"
              onClick={() => {
                chat.stop();
                focusField();
              }}
              className={ROUND}
            >
              <i aria-hidden="true" className="size-2.5 rounded-[2px] bg-primary-foreground" />
            </button>
          ) : (
            <button type="button" aria-label="Wyślij" title="Wyślij" disabled={!canSend} onClick={() => send()} className={`${ROUND} disabled:cursor-default disabled:border-transparent disabled:bg-[#d4d4d8] disabled:text-white`}>
              <ArrowUp size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="flex min-h-3 flex-none items-center justify-center px-3.5 pt-2 pb-2.5 text-xs">
        {shown && openId && (
          <Link href={`${PROGRAM_HOME}/${openId}`} onClick={() => void (goesOnRef.current = true)} className="font-medium text-[#2f5239] no-underline hover:underline">
            Otwórz w Asystencie
          </Link>
        )}
      </div>
    </AskBubble>
  );
}
