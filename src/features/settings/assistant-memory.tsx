"use client";

// "Co o Tobie pamiętam": everything but the goals, which have their own section
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { editMemory, forgetMemories, forgetMemory } from "@/features/assistant/actions";
import { useHealthConsent } from "@/features/health/health-gate";
import { localDate } from "@/features/assistant/chat-texts";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { MAX_MEMORY_CHARS, type MemoryView } from "@/features/assistant/memory/memory-store";
import { MOOD_DAYS } from "@/features/assistant/memory/goals";
import { plPlural } from "@/features/sport/model";
import { shortDay } from "@/features/sport/week-model";
import { BTN_S, Foot, Row, RowError, Section } from "./section";
import { useMemoryChanges, type ShownThing } from "./use-memory-changes";

type Clock = Pick<ChatClock, "timezone" | "today">;
const KIND_NAMES = { plain: "zwyczaj", goal: "cel", difficulty: "trudność", preference: "upodobanie", mood: "samopoczucie" };
const GHOST = "h-8 px-3 text-[13.5px]";

const ORIGINS = { settings: "wpisany w Ustawieniach", habit: "wpisany przy nawyku", project: "wpisany przy projekcie", onboarding: "z pierwszych pytań" };

export function sourceOf({ conversationTitle, createdAt, origin = "chat" }: MemoryView, { timezone, today }: Clock): string {
  if (origin !== "chat") return ORIGINS[origin];
  const date = localDate(createdAt, timezone);
  return `${conversationTitle === null ? "z usuniętej rozmowy" : `z rozmowy „${conversationTitle}”`} · ${date >= today ? "dziś" : shortDay(date)}`;
}

function MemoryItem({ memory, isForgotten, clock, onEdit, onForget, onRestore }: ShownThing & { clock: Clock; onEdit: (text: string) => Promise<boolean>; onForget: () => void; onRestore: () => void }) {
  // null = not being corrected
  const [draft, setDraft] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const editRef = React.useRef<HTMLButtonElement>(null);
  const { text } = memory;

  function stop() {
    setDraft(null);
    // Its button comes back with the next render
    setTimeout(() => editRef.current?.focus());
  }
  // The field stays open until it is saved, so a failed save does not lose what was typed
  function save(e: React.FormEvent) {
    e.preventDefault();
    const next = draft!.trim();
    if (!next || next === text) return stop();
    if (pending) return;
    startTransition(async () => {
      if (await onEdit(next)) stop();
    });
  }

  if (draft !== null && !isForgotten) {
    return (
      <form onSubmit={save} aria-busy={pending} className="flex min-h-14 items-center gap-4 border-t border-black/[.07] px-6 py-2">
        <Input
          autoFocus
          aria-label="Popraw zapamiętaną rzecz"
          value={draft}
          maxLength={MAX_MEMORY_CHARS}
          readOnly={pending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pending) stop();
          }}
          className="h-8 min-w-0 flex-1 rounded-[6px] border-black/10 bg-white px-2.5 text-[13.5px] shadow-xs md:text-[13.5px]"
        />
        <div className="flex flex-none items-center gap-2">
          <Button type="button" variant="ghost" className={GHOST} disabled={pending} onClick={stop}>
            Anuluj
          </Button>
          <Button type="submit" className={GHOST} aria-disabled={pending}>
            Zapisz
          </Button>
        </div>
      </form>
    );
  }
  return (
    <Row
      title={<span className={isForgotten ? "whitespace-normal text-muted-foreground line-through" : "whitespace-normal"}>{text}</span>}
      description={isForgotten ? "zapomniane · możesz cofnąć do wyjścia z Ustawień" : `${KIND_NAMES[memory.kind ?? "plain"]} · ${sourceOf(memory, clock)}${memory.kind === "mood" ? ` · po ${MOOD_DAYS} dniach przestaję z tego korzystać` : ""}`}
    >
      {!isForgotten && (
        <Button key="edit" ref={editRef} variant="ghost" className={GHOST} aria-label={`Popraw: ${text}`} onClick={() => setDraft(text)}>
          Popraw
        </Button>
      )}
      <Button key="forget" variant="outline" className={BTN_S} aria-label={`${isForgotten ? "Cofnij" : "Zapomnij"}: ${text}`} onClick={isForgotten ? onRestore : onForget}>
        {isForgotten ? "Cofnij" : "Zapomnij"}
      </Button>
    </Row>
  );
}

export const whyOff = (isAny: boolean, hasConsent: boolean, health: boolean) =>
  `${isAny ? "Te rzeczy zostają zapisane, ale asystent z nich nie korzysta." : "Asystent niczego nie zapamiętuje."} ${!hasConsent ? "Najpierw potrzebuje Twojej zgody." : health ? "Włączysz ją wyżej." : "Działa tylko ze zgodą na dane o zdrowiu, w zakładce Konto."}`;

// isOn: the switch, false also without a consent
export function AssistantMemory({ memories, isOn, hasConsent, clock }: { memories: MemoryView[]; isOn: boolean; hasConsent: boolean; clock: Clock }) {
  const health = useHealthConsent();
  const { shown, live, error, change, forget, restore } = useMemoryChanges(memories);

  return (
    <Section
      testId="assistant-memory-card"
      nr="09"
      title="Co o Tobie pamiętam"
      name="Pamięć"
      description="Krótkie rzeczy z rozmów, które asystent bierze pod uwagę później. O starsze najpierw zapyta. Każdą możesz poprawić albo usunąć."
      meta={live.length > 0 ? plPlural(live.length, "rzecz", "rzeczy", "rzeczy") : "nic nie pamiętam"}
    >
      {!isOn && (
        <Row
          title="Pamięć jest wyłączona"
          description={whyOff(shown.length > 0, hasConsent, health)}
        />
      )}
      <RowError>{error}</RowError>
      {shown.map((row) => (
        <MemoryItem
          key={row.memory.id}
          memory={row.memory}
          isForgotten={row.isForgotten}
          clock={clock}
          onEdit={(text) => change([{ memory: { ...row.memory, text }, isForgotten: false }], () => editMemory(row.memory.id, text))}
          onForget={() => forget([row], () => forgetMemory(row.memory.id))}
          onRestore={() => restore([row])}
        />
      ))}
      <Foot text="Ze snu i zdrowia zapamiętuję tylko to, co powiesz mi wprost">
        {shown.length > 0 && (
          <Button variant="outline" className={BTN_S} onClick={() => (live.length > 0 ? forget(live, () => forgetMemories(live.map((s) => s.memory.id))) : restore(shown))}>
            {live.length > 0 ? "Zapomnij wszystko" : "Przywróć wszystko"}
          </Button>
        )}
      </Foot>
    </Section>
  );
}
