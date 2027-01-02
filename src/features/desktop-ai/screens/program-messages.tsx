"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { Bubble } from "@/features/assistant/answer-message";
import type { AskAbout } from "@/features/assistant/ask-about";
import { PlaceChip } from "@/features/assistant/ask/place-chip";
import type { ChatConversation, ChatMessage } from "@/features/assistant/chat-core";
import { dayTitle, localDate } from "@/features/assistant/chat-texts";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import type { AssistantChat } from "@/features/assistant/use-assistant-chat";
import type { AiBridge } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { kindOfName, splitNames } from "../attachments";
import { areFilesGone } from "../program-host";
import { CLAUDE } from "./ai-info";
import { FileChips } from "./file-chips";
import { ProgramMessage } from "./program-message";

// Closer to the bottom than this counts as being there
const BOTTOM_PX = 40;

function Question({ message: { text: saved }, about }: { message: ChatMessage; about?: AskAbout }) {
  const { text, names } = splitNames(saved);
  return (
    <div className="flex max-w-[80%] flex-col items-end gap-1.5 self-end">
      {about && <PlaceChip about={about} />}
      {names.length > 0 && <FileChips label="Dołączone pliki" files={names.map((name, i) => ({ id: String(i), name, note: kindOfName(name) }))} className="justify-end" />}
      <Bubble>{text}</Bubble>
    </div>
  );
}

// inBubble: in the narrow bubble at a place, which already names the place and is about now. children: under the last message
export function ProgramMessages({ conversation: { messages, changes, memories }, chat, clock, bridge, canAsk, focusField, inBubble = false, children }: { conversation: ChatConversation; chat: AssistantChat; clock: ChatClock; bridge: AiBridge; canAsk: boolean; focusField: () => void; inBubble?: boolean; children?: ReactNode }) {
  const { openId, running } = chat;
  const boxRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const shownId = useRef(openId);
  const asking = running !== null && running.messageId === null && running.conversationId === openId;

  // New text moves the view only when the end is in sight; an own question and another conversation always do
  useLayoutEffect(() => {
    if (asking || shownId.current !== openId) atBottom.current = true;
    shownId.current = openId;
    const box = boxRef.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  }, [messages, changes, openId, asking]);

  return (
    <div
      ref={boxRef}
      // For scrolling with the keyboard
      tabIndex={0}
      role="region"
      aria-label="Wiadomości"
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        atBottom.current = scrollHeight - scrollTop - clientHeight < BOTTOM_PX;
      }}
      className={cn("min-h-0 flex-1 overflow-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--brand)]", inBubble ? "p-3.5" : "px-7 pt-7 pb-5")}
    >
      <TooltipProvider>
        <div className={cn("mx-auto flex max-w-[720px] flex-col text-sm", inBubble ? "gap-3 leading-[21px]" : "gap-[22px] leading-[22px]")}>
          {messages.map((message, i) => (
            <div key={message.id} className={cn("flex flex-col", inBubble ? "gap-3" : "gap-[22px]")}>
              {!inBubble && (i === 0 || localDate(messages[i - 1].createdAt, clock.timezone) !== localDate(message.createdAt, clock.timezone)) && <div className="self-center text-xs leading-5 text-muted-foreground">{dayTitle(message.createdAt, clock)}</div>}
              {message.role === "user" ? (
                <Question message={message} about={inBubble ? undefined : message.about} />
              ) : (
                <ProgramMessage
                  message={message}
                  changes={changes.filter((c) => c.messageId === message.id)}
                  memory={memories.find((m) => m.messageId === message.id && !m.isForgotten)}
                  focusField={focusField}
                  ai={CLAUDE}
                  bridge={bridge}
                  chat={chat}
                  clock={clock}
                  isLast={i === messages.length - 1}
                  canAsk={canAsk}
                  filesGone={areFilesGone(openId, messages)}
                  onRetry={() => {
                    chat.retry();
                    focusField();
                  }}
                >
                  {i === messages.length - 1 && children}
                </ProgramMessage>
              )}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </div>
  );
}
