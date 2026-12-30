"use client";

import { useRef, useState } from "react";
import { ChevronDown, MessageCircle, Search, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { IconAction } from "@/features/assistant/answer-message";
import { groupConversations, type ChatClock } from "@/features/assistant/conversation-groups";
import type { ConversationSummary } from "@/features/assistant/load-conversations";
import { SOURCE_ICONS } from "@/features/assistant/source-icons";
import { SOURCES } from "@/features/assistant/sources";
import { cn } from "@/lib/utils";

// onOpen also moves the focus to the field, onDelete to the dialog
export function ConversationsPopover({ entries, openId, clock, onOpen, onDelete }: { entries: ConversationSummary[]; openId: string | null; clock: ChatClock; onOpen: (id: string) => void; onDelete: (entry: ConversationSummary) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = useRef(false);
  const groups = groupConversations(entries, clock, query, false);

  function close(then: () => void) {
    chosen.current = true;
    setOpen(false);
    then();
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          chosen.current = false;
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline">
          Rozmowy
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        aria-label="Rozmowy"
        onCloseAutoFocus={(e) => {
          if (chosen.current) e.preventDefault();
        }}
        className="flex max-h-[min(560px,calc(100vh-90px))] w-[360px] flex-col rounded-[10px] p-2"
      >
        <label className="flex h-[34px] flex-none items-center gap-2 rounded-md border border-input bg-white px-2.5 text-muted-foreground focus-within:border-brand focus-within:ring-1 focus-within:ring-brand">
          <Search size={15} aria-hidden="true" className="flex-none" />
          <input type="text" aria-label="Szukaj w rozmowach" placeholder="Szukaj w rozmowach" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground" />
        </label>
        <div className="min-h-0 flex-1 overflow-auto">
          {groups.map(({ title, items }) => (
            <section key={title} aria-label={title}>
              <h2 className="kk-12 m-0 flex justify-between px-2.5 pt-3.5 pb-1.5 leading-5 font-normal">
                <span>{title}</span>
                <span>{items.length}</span>
              </h2>
              {items.map(({ entry, when }) => {
                const source = entry.sources[0];
                const Icon = source ? SOURCE_ICONS[source] : MessageCircle;
                const color = source ? SOURCES[source].color : "#52525b";
                const current = entry.id === openId;
                return (
                  <div key={entry.id} className={cn("flex items-center rounded-lg pr-1 hover:bg-[#f6f6f4]", current && "bg-[#f8f1ed] hover:bg-[#f8f1ed]")}>
                    <button type="button" aria-current={current || undefined} onClick={() => close(() => onOpen(entry.id))} className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent pr-1.5 pl-2 text-left outline-none focus-visible:shadow-focus">
                      <span aria-hidden="true" className="grid size-[30px] flex-none place-items-center rounded-[7px]" style={{ color, background: `${color}1f` }}>
                        <Icon size={15} />
                      </span>
                      <b className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{entry.title}</b>
                      <time dateTime={entry.lastMessageAt} className="flex-none font-mono text-xs text-muted-foreground">
                        {when}
                      </time>
                    </button>
                    <IconAction label={`Usuń rozmowę: ${entry.title}`} title="Usuń rozmowę" aria-haspopup="dialog" className="size-[30px]" onClick={() => close(() => onDelete(entry))}>
                      <Trash2 size={15} aria-hidden="true" />
                    </IconAction>
                  </div>
                );
              })}
            </section>
          ))}
          <div role="status">{groups.length === 0 && <p className="m-0 px-2.5 py-4 text-[13px] text-muted-foreground">{entries.length === 0 ? "Tu pojawią się Twoje rozmowy." : `Brak rozmów z „${query.trim()}”.`}</p>}</div>
        </div>
        <p className="m-0 mt-1 flex-none border-t border-black/[.07] px-2.5 pt-2 pb-1 text-xs leading-4 text-muted-foreground">Rozmowy są zapisane na Twoim koncie.</p>
      </PopoverContent>
    </Popover>
  );
}
