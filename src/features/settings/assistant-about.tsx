"use client";

// The assistant tab of the settings: how the AI talks and what it knows about the person. One choice for every AI they connect.
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { addMemory, editMemory, forgetMemories, forgetMemory, saveMemoryUse, saveTone } from "@/features/assistant/actions";
import { localDate } from "@/features/assistant/chat-texts";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { BEST_TIME_LABEL, healthSourceOf, KEEP_LABEL, splitLabel } from "@/features/assistant/memory/goals";
import { MAX_MEMORIES, MAX_MEMORY_CHARS, type MemoryView } from "@/features/assistant/memory/memory-store";
import { TONE_KEYS, TONE_QUESTION, TONES, type Tone } from "@/features/assistant/memory/tones";
import type { SourceKey } from "@/features/assistant/sources";
import { plPlural } from "@/features/sport/model";
import { useAutosave, useTrackSave } from "./autosave";
import { BTN_S, Foot, Row, RowError, Section, Toggle } from "./section";
import { useMemoryChanges } from "./use-memory-changes";

type Clock = Pick<ChatClock, "timezone" | "today">;
// readers: the connected AI that the person let in, by name
type Memory = { items: MemoryView[]; isUsed: boolean; readers: string[] };
// memory: null = it is switched off for this account
export type AboutSettings = { tone: Tone; memory: Memory | null; clock: Clock };

const FIELD = "h-9 min-w-0 flex-1 rounded-[6px] border-black/10 bg-white px-3 text-[13.5px] shadow-none md:text-[13.5px]";

function ToneCard({ saved }: { saved: Tone }) {
  const { value, set, error } = useAutosave({ tone: saved }, async (patch) => {
    const result = await saveTone(patch.tone!);
    if (result.ok) toast(`Od następnej rozmowy: ${TONES[patch.tone!].label}`);
    return result;
  });
  const id = React.useId();
  return (
    <Section
      testId="tone-card"
      nr="02"
      title="Jak AI z Tobą rozmawia"
      name="Ton rozmowy"
      description="Zmienia się tylko sposób mówienia. Wybór działa od następnej rozmowy. W aplikacjach Claude i ChatGPT ton może być słabszy."
    >
      <RadioGroup
        aria-label="Ton rozmowy"
        value={value.tone}
        onValueChange={(tone) => set({ tone: tone as Tone })}
        className="gap-0"
      >
        {TONE_KEYS.map((key) => (
          <label key={key} htmlFor={`${id}-${key}`} className="flex cursor-pointer items-start gap-5 border-t border-black/[.07] px-7 py-3.5 hover:bg-[#fbfbfa]">
            <RadioGroupItem id={`${id}-${key}`} value={key} aria-label={TONES[key].label} aria-describedby={`${id}-${key}-about`} className="mt-0.5 data-[state=checked]:border-[5px] data-[state=checked]:border-[#3f7350] [&_svg]:hidden" />
            <span className="flex min-w-0 flex-col gap-1">
              <b className="text-sm leading-5 font-medium">{TONES[key].label}</b>
              <span id={`${id}-${key}-about`} className="flex flex-col gap-1.5">
                <span className="text-[13px] leading-[19px] text-[#52525b]">{TONES[key].description}</span>
                <span className="text-sm leading-5">{`„${TONES[key].example}”`}</span>
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      <RowError>{error}</RowError>
      <Foot text={`Przykładowe odpowiedzi na „${TONE_QUESTION}”`} />
    </Section>
  );
}

// An area-less goal from the first questions is the answer to "O czym marzysz?"
const kindName = ({ kind = "plain", origin, area, text }: MemoryView) =>
  splitLabel({ kind, text }).label ?? (kind === "goal" ? (origin === "onboarding" && !area ? "Marzenie" : "Cel") : { difficulty: "Trudne dla Ciebie", preference: "Ważne dla Ciebie", plain: "Warto wiedzieć", mood: "Samopoczucie" }[kind]);

const ORIGINS = { chat: "z rozmowy", settings: "wpisane tutaj", habit: "wpisane przy nawyku", project: "wpisane przy projekcie", onboarding: "z pierwszych pytań" };
const ACCESS: Partial<Record<SourceKey | "any", string>> = { sport: "do Sportu", sleep: "do snu", food: "do Odżywiania", any: "do Sportu, snu albo Odżywiania" };

function detailsOf(memory: MemoryView, { timezone, today }: Clock): string {
  const date = localDate(memory.createdAt, timezone);
  const health = healthSourceOf(memory);
  return [memory.reason && `po co: ${memory.reason}`, `${ORIGINS[memory.origin ?? "chat"]}, ${date >= today ? "dziś" : `${Number(date.slice(8))}.${date.slice(5, 7)}`}`, health && `AI widzi to tylko z dostępem ${ACCESS[health]}`].filter(Boolean).join(" · ");
}

// The field stays open until it is saved, so a failed save does not lose what was typed
function TextForm({ label, text = "", placeholder, maxLength = MAX_MEMORY_CHARS, onSave, onClose }: { label: string; text?: string; maxLength?: number; placeholder?: string; onSave: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [draft, setDraft] = React.useState(text);
  const [pending, startTransition] = React.useTransition();
  function save(e: React.FormEvent) {
    e.preventDefault();
    const next = draft.trim();
    if (pending || !next) return;
    if (next === text) return onClose();
    startTransition(async () => {
      if (await onSave(next)) onClose();
    });
  }
  return (
    <form onSubmit={save} aria-busy={pending} className="flex min-w-0 flex-1 items-center gap-5">
      <Input autoFocus aria-label={label} placeholder={placeholder} value={draft} maxLength={maxLength} readOnly={pending} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Escape" && !pending && onClose()} className={FIELD} />
      <div className="flex flex-none items-center gap-2.5">
        <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>
          Anuluj
        </Button>
        <Button type="submit" disabled={!draft.trim()} aria-disabled={pending}>
          Zapisz
        </Button>
      </div>
    </form>
  );
}

function MemoryCard({ memory: { items, isUsed, readers }, clock, canConnect }: { memory: Memory; clock: Clock; canConnect: boolean }) {
  const { shown, live, error, change, forget, restore } = useMemoryChanges(items);
  const use = useAutosave({ isUsed }, (patch) => saveMemoryUse(patch.isUsed!));
  const track = useTrackSave();
  // The id of the thing being corrected, or "new"
  const [edited, setEdited] = React.useState<string | null>(null);
  // One form at a time, so another one never closes it or drops what was typed. Focus goes back to the button that opened it.
  const buttons = React.useRef(new Map<string, HTMLButtonElement | null>());
  const closed = React.useRef<string | null>(null);
  const close = () => {
    closed.current = edited;
    setAddError("");
    setEdited(null);
  };
  React.useEffect(() => {
    if (edited !== null || closed.current === null) return;
    buttons.current.get(closed.current)?.focus();
    closed.current = null;
  }, [edited]);
  const [addError, setAddError] = React.useState("");
  const [isWiping, setWiping] = React.useState(false);
  // Forgotten together, without "Cofnij"
  const [wiped, setWiped] = React.useState<string[]>([]);
  // Next hides the left route with its state, and the dialog lies above it
  React.useLayoutEffect(() => () => setWiping(false), []);
  const order = (memory: MemoryView) => ["Cel", "Marzenie", "Trudne dla Ciebie", "Ważne dla Ciebie", BEST_TIME_LABEL, KEEP_LABEL, "Warto wiedzieć", "Samopoczucie"].indexOf(kindName(memory));
  const rows = shown.filter((row) => !(row.isForgotten && wiped.includes(row.memory.id))).sort((a, b) => order(a.memory) - order(b.memory));

  // The thing can disappear while its form is open
  const isEditing = edited === "new" || live.some(({ memory }) => memory.id === edited);

  async function add(text: string) {
    setAddError("");
    const result = await track(addMemory(text)).catch(() => null);
    if (!result?.ok) setAddError(result?.message ?? "Nie udało się zapisać. Spróbuj ponownie.");
    return result?.ok === true;
  }

  return (
    <Section testId="about-memory-card" nr="03" title="Co AI o Tobie wie" name="Pamięć" description="Tylko to, co powiesz wprost albo zapiszesz tutaj. Jedna lista dla każdego AI, które połączysz." meta={`${live.length} z ${MAX_MEMORIES}`}>
      {readers.length > 0 ? (
        <Row title="AI korzysta z tej listy" description={use.value.isUsed ? `Z dostępem: ${readers.join(", ")}` : "AI nie widzi tej listy. Zostaje na Twoim koncie, a Ty możesz ją dalej zmieniać."}>
          <Toggle label="AI korzysta z tej listy" checked={use.value.isUsed} onChange={(next) => use.set({ isUsed: next })} />
        </Row>
      ) : (
        <Row title="Żadne AI nie czyta tej listy" description="Na razie jest tylko na Twoim koncie. Przy łączeniu AI zdecydujesz, czy może ją czytać.">
          {canConnect && (
            <Button asChild variant="outline" className={BTN_S}>
              <Link href="/ustawienia/polaczenia">Połącz AI</Link>
            </Button>
          )}
        </Row>
      )}
      <RowError>{error || use.error || addError}</RowError>
      {rows.map((row) => {
        const { memory, isForgotten } = row;
        const { prefix, text: shownText } = splitLabel(memory);
        return (
          <div key={memory.id} className="flex min-h-[72px] items-center gap-5 border-t border-black/[.07] px-7 py-3.5">
            <span className="w-[118px] flex-none text-[12.5px] leading-[17px] text-muted-foreground">{kindName(memory)}</span>
            {edited === memory.id && !isForgotten ? (
              <TextForm label={`Popraw: ${kindName(memory)}`} text={shownText} maxLength={MAX_MEMORY_CHARS - prefix.length} onSave={(own) => {
                const text = prefix + own;
                return change([{ memory: { ...memory, text }, isForgotten: false }], () => editMemory(memory.id, text));
              }} onClose={close} />
            ) : (
              <>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className={isForgotten ? "text-sm leading-5 break-words text-muted-foreground line-through" : "text-sm leading-5 font-medium break-words"}>
                    {shownText}
                    {!isForgotten && !["any", null].includes(healthSourceOf(memory)) && <span className="ml-1.5 inline-block rounded-[4px] border border-black/10 px-1.5 font-mono text-[11px] leading-4 font-normal text-[#52525b]">zdrowie</span>}
                  </div>
                  <div className="text-[12.5px] leading-[18px] break-words text-muted-foreground">{isForgotten ? "AI już o tym nie wie" : detailsOf(memory, clock)}</div>
                </div>
                <div className="flex flex-none items-center gap-2.5">
                  {!isForgotten && (
                    <Button ref={(node) => void buttons.current.set(memory.id, node)} variant="ghost" disabled={isEditing} aria-label={`Popraw: ${memory.text}`} onClick={() => setEdited(memory.id)}>
                      Popraw
                    </Button>
                  )}
                  <Button variant="outline" className={BTN_S} aria-label={`${isForgotten ? "Cofnij" : "Zapomnij"}: ${memory.text}`} onClick={() => (isForgotten ? restore([row]) : forget([row], () => forgetMemory(memory.id)))}>
                    {isForgotten ? "Cofnij" : "Zapomnij"}
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {rows.length === 0 && edited !== "new" && <Row title="Lista jest pusta" description="Dopisz coś, co warto wiedzieć przy planowaniu, na przykład „We wtorki wieczorem mam próby chóru”." />}
      {edited === "new" && (
        <div className="flex min-h-[72px] items-center border-t border-black/[.07] px-7 py-3.5">
          <TextForm label="Nowa rzecz do zapamiętania" placeholder="np. We wtorki wieczorem mam próby chóru" onSave={add} onClose={close} />
        </div>
      )}
      <Foot text="Nie wpisuj chorób, leków ani diagnoz">
        <span className="flex gap-2">
          {live.length > 0 && (
            <Button variant="ghost" onClick={() => setWiping(true)}>
              Zapomnij wszystko
            </Button>
          )}
          <Button ref={(node) => void buttons.current.set("new", node)} variant="outline" className={BTN_S} disabled={isEditing || live.length >= MAX_MEMORIES} onClick={() => setEdited("new")}>
            Dopisz
          </Button>
        </span>
      </Foot>
      <ConfirmDialog
        open={isWiping}
        onOpenChange={setWiping}
        title="Zapomnieć wszystko?"
        description={`Usuniesz całą listę: ${plPlural(live.length, "rzecz", "rzeczy", "rzeczy")}. Tego nie da się cofnąć. Bloki i nawyki w aplikacji zostają. To, co AI już przeczytało w rozmowach, zostaje w firmie, która je prowadzi.`}
        confirmLabel="Zapomnij wszystko"
        hasTrash={false}
        onConfirm={() => {
          setWiping(false);
          setWiped(shown.map((row) => row.memory.id));
          void change(live.map(({ memory }) => ({ memory, isForgotten: true })), () => forgetMemories(live.map((row) => row.memory.id))).then((ok) => {
            if (!ok) setWiped([]);
          });
        }}
      />
    </Section>
  );
}

// canConnect: this account has the tab "Połączenia"
export function AssistantAbout({ tone, memory, clock, canConnect }: AboutSettings & { canConnect: boolean }) {
  return (
    <>
      <ToneCard saved={tone} />
      {memory && <MemoryCard memory={memory} clock={clock} canConnect={canConnect} />}
    </>
  );
}
