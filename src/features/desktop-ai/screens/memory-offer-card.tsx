"use client";

import { useRef, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { ShownMemory } from "@/features/assistant/returns/note-saves";
import type { AssistantChat } from "@/features/assistant/use-assistant-chat";

// Nothing is remembered without the click. memory: what was saved from it
export function MemoryOfferCard({ messageId, text, memory, chat, onRefused }: { messageId: string; text: string; memory: ShownMemory | undefined; chat: Pick<AssistantChat, "keepOffer" | "refuseOffer" | "forgetMemory">; onRefused: () => void }) {
  const isBusy = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const label = memory ? "Zapamiętane" : "Zapamiętać to na przyszłość?";
  async function run(save: () => Promise<unknown>) {
    if (isBusy.current) return;
    isBusy.current = true;
    setIsSaving(true);
    await save();
    isBusy.current = false;
    setIsSaving(false);
  }
  return (
    <div role="group" aria-label={label} className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-[10px] border border-input bg-white py-3 pr-3 pl-4 shadow-[0_1px_2px_rgba(0,0,0,.05)]">
      <div className="min-w-0 flex-[1_1_260px]">
        <small className="block text-[12.5px] leading-[17px] text-muted-foreground">{label}</small>
        <b className="block text-sm leading-5 font-medium break-words">{memory?.text ?? text}</b>
        {memory && (
          <small className="block text-[12.5px] leading-[17px] text-muted-foreground">
            Znajdziesz to w <Link href="/ustawienia/asystent" className="text-[#2f5239] underline underline-offset-2">Ustawieniach, w zakładce Asystent</Link>.
          </small>
        )}
      </div>
      {!memory && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-disabled={isSaving}
          onClick={() => {
            if (isBusy.current) return;
            // The card goes away together with its focus
            onRefused();
            void chat.refuseOffer(messageId);
          }}
        >
          Nie
        </Button>
      )}
      {/* One button in both states, so it keeps the focus */}
      <Button type="button" size="sm" variant="outline" aria-disabled={isSaving} onClick={() => void run(() => (memory ? chat.forgetMemory(memory.id, "Cofnięte") : chat.keepOffer(messageId)))}>
        {memory ? "Cofnij" : "Zapamiętaj"}
      </Button>
    </div>
  );
}
