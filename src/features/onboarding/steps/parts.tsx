import { useId, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";

import { MAX_GOAL_CHARS } from "@/features/assistant/memory/goals";
import { cn } from "@/lib/utils";

export const INPUT =
  "h-9 w-full min-w-0 rounded-[6px] border border-black/10 bg-white px-3 text-sm text-[#18181b] shadow-xs outline-none placeholder:text-[#6b6b73] focus:border-[#a1a1aa] focus:shadow-[0_0_0_3px_rgba(24,24,27,.06)] aria-invalid:border-[#d92d20] aria-invalid:shadow-[0_0_0_3px_rgba(217,45,32,.12)]";

export const CHIP =
  "inline-flex h-8 cursor-pointer items-center rounded-[6px] border border-black/10 bg-white px-2.5 text-[13px] font-medium whitespace-nowrap text-[#3f3f46] shadow-[0_1px_2px_rgba(0,0,0,.04)] outline-none hover:bg-[#f6f6f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3f7350] aria-pressed:border-selected aria-pressed:bg-selected aria-pressed:text-selected-foreground aria-checked:border-selected aria-checked:bg-selected aria-checked:text-selected-foreground";

export const HINT = "m-0 text-[13px] leading-[18px] text-[#52525b]";

// question: which of the four questions about the person this is
export function StepHeading({ title, question, children }: { title: string; question?: number; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {question && (
        <span className="kk-12">
          O Tobie · <b>{question} z 4</b>
        </span>
      )}
      <h1 className="m-0 font-[family-name:var(--font-heading)] text-[34px] leading-[38px] font-medium tracking-[-.03em]">{title}</h1>
      <p className="m-0 text-sm leading-5 text-[#52525b]">{children}</p>
    </div>
  );
}

// Arrow keys in a radio group move the focus and the choice, as in native radio fields
export function onArrowKeys(e: KeyboardEvent<HTMLElement>) {
  const offset = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (offset === 0) return;
  e.preventDefault();
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
  const i = radios.indexOf(document.activeElement as HTMLElement);
  const target = radios[(i + offset + radios.length) % radios.length];
  target?.focus();
  target?.click();
}

const TILE =
  "flex cursor-pointer gap-2.5 rounded-[8px] border border-black/10 bg-white px-3.5 text-left text-sm font-medium text-[#18181b] shadow-[0_1px_2px_rgba(0,0,0,.04)] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3f7350] disabled:cursor-default disabled:opacity-50 aria-checked:border-[#3f7350] aria-checked:shadow-[0_0_0_1px_#3f7350]";

// One answer. `inTabOrder`: only one radio of a group is in the tab order.
export function RadioTile({ checked, inTabOrder, onSelect, className, children }: { checked: boolean; inTabOrder: boolean; onSelect: () => void; className?: string; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={checked} tabIndex={inTabOrder ? 0 : -1} onClick={onSelect} className={cn(TILE, "min-h-12 items-center", className)}>
      <i aria-hidden="true" className={cn("size-4 flex-none rounded-full border border-[#8a8a86]", checked && "border-[5px] border-[#3f7350]")} />
      {children}
    </button>
  );
}

export function CheckTile({ checked, disabled, onToggle, children }: { checked: boolean; disabled?: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} onClick={onToggle} className={cn(TILE, "min-h-11 items-center")}>
      <span aria-hidden="true" className={cn("grid size-4 flex-none place-items-center rounded-[4px] border border-[#8a8a86] bg-white text-transparent shadow-xs", checked && "border-[#3f7350] bg-[#3f7350] text-white")}>
        <Check size={11} strokeWidth={3.5} />
      </span>
      {children}
    </button>
  );
}

const AREA =
  "block w-full resize-none rounded-[6px] border border-black/10 bg-white px-3 py-2.5 text-sm leading-5 text-[#18181b] shadow-xs outline-none placeholder:text-[#6b6b73] focus:border-[#a1a1aa] focus:shadow-[0_0_0_3px_rgba(24,24,27,.06)]";

export function OwnWords({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm leading-5 font-medium">
        {label}
        <small className="ml-1.5 text-[13px] font-normal text-[#6b6b73]">nieobowiązkowe</small>
      </label>
      <textarea id={id} aria-describedby={`${id}-hint`} className={cn(AREA, "h-[110px]")} maxLength={MAX_GOAL_CHARS} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      <p id={`${id}-hint`} className={HINT}>
        Nie pisz tu o chorobach, lekach ani diagnozach.
      </p>
    </div>
  );
}

export function BigText({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (text: string) => void }) {
  return <textarea aria-label={label} className={cn(AREA, "h-[110px] text-base leading-6")} maxLength={MAX_GOAL_CHARS} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />;
}
