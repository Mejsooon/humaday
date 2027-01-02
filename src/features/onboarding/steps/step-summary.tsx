"use client";

// Everything the person has said about themselves, before it is saved. One line is one thing in the memory.
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { KEEP_LABEL, MAX_GOAL_CHARS } from "@/features/assistant/memory/goals";
import { TONES } from "@/features/assistant/memory/tones";
import { cn } from "@/lib/utils";
import { aboutLines, GOALS, HEALTH_GOALS, STEP, type Line, type OnboardingDraft, type Step } from "../model";
import { HINT, INPUT, StepHeading } from "./parts";

const ROW = "flex min-h-[49px] items-center gap-3 border-t border-black/[.07] py-1 pr-2 pl-4 first:border-t-0";
const LABEL = "w-28 flex-none text-[12.5px] leading-[17px] text-[#6b6b73]";
const TEXT = "min-w-0 flex-1 text-sm leading-5 font-medium [overflow-wrap:anywhere]";
const ACTION = "h-8 px-2 text-[13.5px]";

export function StepSummary({ draft, onChange, goTo }: { draft: OnboardingDraft; onChange: (next: OnboardingDraft) => void; goTo: (step: Step) => void }) {
  const { about } = draft;
  const lines = aboutLines(about);
  // What is typed counts at once, so "Zapisz" never leaves out a line with an open field; `before` is for "Anuluj"
  const [edited, setEdited] = useState<{ id: string; before: string } | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement | null>());
  // The line whose buttons have just changed: its new button takes the focus, otherwise Enter would save everything
  const closed = useRef<string | null>(null);
  useEffect(() => {
    if (closed.current === null) return;
    buttons.current.get(closed.current)?.focus();
    closed.current = null;
  }, [edited, about.removed]);

  const setText = (id: string, text: string) => onChange({ ...draft, about: { ...about, edits: { ...about.edits, [id]: text } } });
  function setRemoved(id: string, isRemoved: boolean) {
    closed.current = id;
    onChange({ ...draft, about: { ...about, removed: isRemoved ? [...about.removed, id] : about.removed.filter((key) => key !== id) } });
  }
  function close(line: Line, text: string) {
    if (edited && (text !== line.text || !text.trim())) setText(line.id, text.trim() ? text : edited.before);
    closed.current = line.id;
    setEdited(null);
  }

  const jump = (label: string, text: string, step: Step) => (
    <div className={ROW}>
      <span className={LABEL}>{label}</span>
      <span className={TEXT}>{text}</span>
      <Button variant="ghost" className={ACTION} aria-label={`Zmień: ${label}`} onClick={() => goTo(step)}>
        Zmień
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3.5">
      <StepHeading title="Tyle o Tobie wiem">Sprawdź, zanim to zapiszę. Później zmienisz wszystko w Ustawieniach.</StepHeading>
      <div className="rounded-[10px] border border-black/10 bg-white shadow-xs">
        {jump(
          "Cele",
          GOALS.filter((goal) => draft.goals.includes(goal.key))
            .map((goal) => goal.title)
            .join(", "),
          STEP.goals,
        )}
        {lines.map((line) => (
          <div key={line.id} className={ROW}>
            <span className={LABEL}>{line.label}</span>
            {edited?.id === line.id ? (
              <>
                <input
                  autoFocus
                  aria-label={`Popraw: ${line.label}`}
                  className={cn(INPUT, "h-8 flex-1")}
                  maxLength={line.kind === "keep" ? MAX_GOAL_CHARS - `${KEEP_LABEL}: `.length : MAX_GOAL_CHARS}
                  value={line.text}
                  onChange={(e) => setText(line.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
                    // Enter here only closes the field and does not save everything
                    e.preventDefault();
                    close(line, e.key === "Enter" ? line.text : edited.before);
                  }}
                />
                <Button variant="ghost" className={ACTION} onClick={() => close(line, edited.before)}>
                  Anuluj
                </Button>
                <Button variant="outline" className={ACTION} onClick={() => close(line, line.text)}>
                  Gotowe
                </Button>
              </>
            ) : (
              <>
                <span className={cn(TEXT, line.isRemoved && "font-normal text-[#6b6b73] line-through")}>{line.text}</span>
                {line.isRemoved ? (
                  <Button ref={(node) => void buttons.current.set(line.id, node)} variant="ghost" className={ACTION} aria-label={`Przywróć: ${line.text}`} onClick={() => setRemoved(line.id, false)}>
                    Przywróć
                  </Button>
                ) : (
                  <>
                    <Button
                      ref={(node) => void buttons.current.set(line.id, node)}
                      variant="ghost"
                      className={ACTION}
                      disabled={edited !== null}
                      aria-label={line.kind === "time" ? `Zmień: ${line.label}` : `Popraw: ${line.text}`}
                      onClick={() => (line.kind === "time" ? goTo(STEP.time) : setEdited({ id: line.id, before: line.text }))}
                    >
                      {line.kind === "time" ? "Zmień" : "Popraw"}
                    </Button>
                    <Button variant="ghost" size="icon" className="size-8 text-[#52525b]" aria-label={`Usuń: ${line.text}`} title="Usuń" onClick={() => setRemoved(line.id, true)}>
                      <X size={14} aria-hidden="true" />
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        ))}
        {jump("Ton rozmowy", TONES[draft.tone].label, STEP.tone)}
      </div>
      <p className={HINT}>
        {lines.length === 0 && "O reszcie opowiesz, kiedy zechcesz. "}
        AI zobaczy to dopiero, gdy je połączysz i na to pozwolisz.
        {draft.goals.some((goal) => HEALTH_GOALS.includes(goal)) && " Cele o treningu, śnie i jedzeniu zobaczy tylko z dostępem do tych modułów."}
      </p>
    </div>
  );
}
