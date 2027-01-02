"use client";

// Shared by the two consent screens: connecting an app (ConnectForm) and the AI in the desktop app (AccessForm). The
// texts are a part of both consents: a change needs a new MCP_CONSENT_VERSION and a new PROGRAM_CONSENT_VERSION.
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { LINK } from "@/components/auth/parts";
import { Checkbox } from "@/components/ui/checkbox";
import { ConsentBox } from "@/features/assistant/consent-box";
import type { ReadModule } from "@/features/assistant/sources";
import { cn } from "@/lib/utils";
import type { ConnectModule } from "./consent";

const ROW = "grid grid-cols-[minmax(0,1fr)_76px_108px] items-center border-t border-black/[.07] pt-[9px] pb-2.5 pl-4";

export type Choice = { read: ReadModule[]; change: ReadModule[] };

export const pickedHealth = (modules: ConnectModule[], read: ReadModule[]) => modules.filter((m) => m.health && read.includes(m.key));

// The consent covers the ticked modules, so one more with health data needs it again
export const addsHealth = (modules: ConnectModule[], before: ReadModule[], next: ReadModule[]) => pickedHealth(modules, next).some(({ key }) => !before.includes(key));

export function Disclosure({ isOpen, controls, onToggle, className, children }: { isOpen: boolean; controls: string; onToggle: () => void; className?: string; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={isOpen} aria-controls={controls} className={cn(LINK, "inline-flex items-center gap-1 whitespace-nowrap", className)} onClick={onToggle}>
      {children}
      <ChevronDown aria-hidden="true" className={cn("size-[13px] transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} />
    </button>
  );
}

export function ModuleTable({ modules, read, change, onChange }: { modules: ConnectModule[]; onChange: (next: Choice) => void } & Choice) {
  const id = useId();
  const open = modules.filter(({ closed }) => !closed).map(({ key }) => key);
  const isAll = open.every((key) => read.includes(key));
  const without = (list: ReadModule[], key: ReadModule) => list.filter((k) => k !== key);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-2.5">
          <h2 id={id} className="m-0 font-[family-name:var(--font-heading)] text-lg leading-6 font-medium tracking-[-.01em]">
            Co udostępniasz
          </h2>
          <span className="text-[13px] text-[#52525b]">
            {read.length} z {open.length} modułów
          </span>
        </div>
        <button type="button" className={LINK} onClick={() => onChange(isAll ? { read: [], change: [] } : { read: open, change })}>
          {isAll ? "Odznacz wszystko" : "Zaznacz cały odczyt"}
        </button>
      </div>
      <div role="group" aria-labelledby={id} className="rounded-lg border border-black/[.07]">
        <div aria-hidden="true" className={cn(ROW, "border-t-0 py-2.5")}>
          <span className="kk-12">Moduł</span>
          <span className="kk-12 text-center">Odczyt</span>
          <span className="kk-12 text-center">Modyfikacja</span>
        </div>
        {modules.map(({ key, label, text, health, closed }) => (
          <div key={key} className={ROW}>
            <div>
              <span className={cn("flex items-center gap-2 text-sm leading-5 font-medium", closed && "text-[#52525b]")}>
                {label}
                {health && <span className="kk-12 inline-flex h-[18px] items-center rounded-[4px] border border-black/10 px-1.5 text-[10px] text-[#52525b]">zdrowie</span>}
              </span>
              <p id={`${id}-${key}`} className="m-0 mt-px text-[13px] leading-[18px] text-[#52525b]">
                {text}
              </p>
            </div>
            {closed ? (
              <span className="col-span-2 justify-self-center text-[13px] text-[#52525b]">Zamknięte</span>
            ) : (
              <>
                <Checkbox
                  className="justify-self-center"
                  aria-label={`${label}: odczyt`}
                  aria-describedby={`${id}-${key}`}
                  checked={read.includes(key)}
                  onCheckedChange={(on) => onChange(on === true ? { read: [...read, key], change } : { read: without(read, key), change: without(change, key) })}
                />
                <Checkbox
                  className="justify-self-center"
                  aria-label={`${label}: modyfikacja`}
                  aria-describedby={`${id}-${key}`}
                  checked={change.includes(key)}
                  onCheckedChange={(on) => onChange(on === true ? { read: read.includes(key) ? read : [...read, key], change: [...change, key] } : { read, change: without(change, key) })}
                />
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// What the person says about themselves. Apart from the modules, so "Zaznacz cały odczyt" never ticks it (decision of Mejson).
export function AboutPersonBox({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className={cn(ROW, "rounded-lg border border-black/[.07]")}>
      <div className="col-span-2">
        <span className="text-sm leading-5 font-medium">O Tobie</span>
        <p id={id} className="m-0 mt-px text-[13px] leading-[18px] text-[#52525b]">
          Co jest dla Ciebie trudne, o czym marzysz, na czym Ci zależy i co dopiszesz w Ustawieniach. Nowe rzeczy AI zapisuje tylko po Twoim kliknięciu.
        </p>
      </div>
      <Checkbox className="justify-self-center" aria-label="O Tobie: odczyt" aria-describedby={id} checked={checked} onCheckedChange={(on) => onChange(on === true)} />
    </div>
  );
}

// Stays in view while the list scrolls. The fade says there is more of it; at the end it covers only the gap.
export function ConsentFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("sticky bottom-0 flex flex-col gap-3.5 border-t border-black/[.07] bg-white pt-4 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:mb-px before:h-6 before:bg-linear-to-b before:from-white/0 before:to-white", className)}>
      {children}
    </div>
  );
}

// text: the visible sentence, children: the rest as a list
export function DataInfo({ text, className, children }: { text: ReactNode; className?: string; children: ReactNode }) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 text-[13px] leading-[18px]">
      <p className="m-0">
        {text}
        <Disclosure isOpen={isOpen} controls={id} className={className} onToggle={() => setOpen(!isOpen)}>
          Co to znaczy?
        </Disclosure>
      </p>
      <ul id={id} hidden={!isOpen} className="m-0 list-disc space-y-1 pl-[18px] text-[#52525b]">
        {children}
      </ul>
    </div>
  );
}

// isAsked: the person went on without the consent
export function HealthConsent({ label, health, agreed, onChange, isAsked }: { label: string; health: ConnectModule[]; agreed: boolean; onChange: (on: boolean) => void; isAsked: boolean }) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  if (health.length === 0) return null;
  return (
    <ConsentBox label={label} className="text-[13px] leading-[18px]" checked={agreed} onChange={onChange} error={isAsked && !agreed && "Zaznacz zgodę albo odznacz moduły ze znakiem „zdrowie”."}>
      <Disclosure isOpen={isOpen} controls={id} className="ml-1.5" onToggle={() => setOpen(!isOpen)}>
        {isOpen ? "Ukryj moduły" : "Pokaż moduły"}
      </Disclosure>
      <p id={id} hidden={!isOpen} className="m-0 mt-2 text-[#52525b]">
        {health.map(({ label }) => label).join(", ")}
      </p>
    </ConsentBox>
  );
}
