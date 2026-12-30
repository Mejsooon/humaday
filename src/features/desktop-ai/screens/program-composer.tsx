"use client";

import type { ReactNode, RefObject } from "react";
import { ArrowUp, Check, ChevronDown } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { MAX_QUESTION_CHARS } from "@/features/assistant/instructions";
import type { AssistantChat } from "@/features/assistant/use-assistant-chat";
import type { AiInfo } from "./ai-info";
import { AiTile } from "./ai-tile";

const ROUND = "grid size-8 flex-none cursor-pointer place-items-center rounded-full border border-primary-border bg-primary p-0 text-primary-foreground outline-none focus-visible:shadow-focus";

// children: the suggestions above the field
export function ProgramComposer({ chat, ai, fieldRef, canAsk, children }: { chat: AssistantChat; ai: AiInfo; fieldRef: RefObject<HTMLTextAreaElement | null>; canAsk: boolean; children?: ReactNode }) {
  const { text } = chat.draft;
  const length = text.trim().length;
  const canSend = canAsk && length > 0 && length <= MAX_QUESTION_CHARS;
  const focusField = () => fieldRef.current?.focus();

  function send() {
    if (!canSend) return;
    chat.send();
    focusField();
  }

  return (
    <div className="px-7 pt-1 pb-[18px]">
      <div className="mx-auto flex max-w-[720px] flex-col gap-2">
        {children}
        <div className="flex flex-col rounded-xl border border-input bg-white shadow-[0_1px_2px_rgba(0,0,0,.05)] focus-within:border-[#a1a1aa] focus-within:shadow-[0_0_0_3px_rgba(24,24,27,.06)]">
          <Textarea
            ref={fieldRef}
            rows={2}
            aria-label="Wiadomość"
            aria-invalid={length > MAX_QUESTION_CHARS || undefined}
            placeholder={chat.conversation || chat.openId ? "Odpowiedz albo dopytaj" : "Napisz pytanie albo co zmienić"}
            value={text}
            onChange={(e) => chat.setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            className="max-h-[180px] min-h-[52px] resize-none rounded-xl border-0 px-3.5 pt-3 pb-1 text-sm leading-5 shadow-none focus-visible:ring-0 aria-invalid:ring-0 md:text-sm"
          />
          <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-2">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                type="button"
                aria-label={`Kto odpowiada: ${ai.name}`}
                className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2.5 text-[13px] font-medium text-[#52525b] outline-none hover:bg-black/5 hover:text-foreground focus-visible:shadow-focus aria-expanded:bg-black/5 aria-expanded:text-foreground"
              >
                <AiTile ai={ai} small />
                {ai.name}
                <ChevronDown size={13} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={8} aria-label="Kto odpowiada" className="w-[280px]">
                <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">Kto odpowiada</DropdownMenuLabel>
                <DropdownMenuItem role="menuitemradio" aria-checked className="min-h-11 gap-2.5 rounded-md px-2 py-1">
                  <AiTile ai={ai} small />
                  <span className="flex flex-1 flex-col text-[13.5px] leading-5">
                    {ai.name}
                    <small className="text-xs leading-4 text-muted-foreground">{chat.openId ? "Odpowiada w tej rozmowie" : "Połączony"}</small>
                  </span>
                  <Check size={15} aria-hidden="true" className="text-brand" />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="flex-1" />
            {length > MAX_QUESTION_CHARS && <span role="status" className="text-[12.5px] font-medium text-destructive-foreground tabular-nums">{`${length} / ${MAX_QUESTION_CHARS} znaków`}</span>}
            {chat.running && chat.running.conversationId === chat.openId ? (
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
                <i aria-hidden="true" className="size-[11px] rounded-[2px] bg-primary-foreground" />
              </button>
            ) : (
              <button type="button" aria-label="Wyślij" title="Wyślij" disabled={!canSend} onClick={send} className={`${ROUND} disabled:cursor-default disabled:border-transparent disabled:bg-[#d4d4d8] disabled:text-white`}>
                <ArrowUp size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <span className="text-center text-xs text-muted-foreground">{`${ai.name} może się mylić. Sprawdzaj liczby, zanim coś zmienisz.`}</span>
      </div>
    </div>
  );
}
