"use client";

import { useState } from "react";

import { FieldError, LINK } from "@/components/auth/parts";
import { Checkbox } from "@/components/ui/checkbox";
import { ConsentBox } from "@/features/assistant/consent-box";
import type { ChangeModule, ReadModule } from "@/features/assistant/sources";
import type { ConnectModule } from "@/features/mcp/consent";
import { cn } from "@/lib/utils";

const ROW = "grid grid-cols-[minmax(0,1fr)_76px_108px] items-center border-t border-black/[.07] pt-1 pb-[5px] pl-3.5";

// The button is outside the form
export const ACCESS_FORM = "desktop-ai-access";
export type Access = { read: ReadModule[]; change: ChangeModule[]; agreed: boolean };

// The same rules as in ConnectForm of src/features/mcp. The texts are a part of the consent: a change needs a new
// PROGRAM_CONSENT_VERSION.
export function AccessForm({ modules, access, onChange, onConnect, error }: { modules: ConnectModule[]; access: Access; onChange: (access: Access) => void; onConnect: () => void; error: string }) {
  const { read, change, agreed } = access;
  // "Połącz" was pressed without the consent
  const [isAsked, setAsked] = useState(false);
  const open = modules.filter(({ closed }) => !closed).map(({ key }) => key);
  const isAll = open.every((key) => read.includes(key));
  const health = modules.filter((m) => m.health && read.includes(m.key));

  // The consent names the modules, so one more needs it again
  function choose(next: ReadModule[], nextChange: ChangeModule[]) {
    const isMore = modules.some((m) => m.health && next.includes(m.key) && !read.includes(m.key));
    if (isMore) setAsked(false);
    onChange({ read: next, change: nextChange, agreed: agreed && !isMore });
  }

  return (
    <form
      id={ACCESS_FORM}
      className="[&_[data-state=checked]]:border-brand [&_[data-state=checked]]:bg-brand flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (read.length === 0) return;
        if (health.length > 0 && !agreed) return setAsked(true);
        onConnect();
      }}
    >
      <div role="group" aria-label="Moduły" className="rounded-lg border border-black/[.07]">
        <div className={cn(ROW, "border-t-0 py-2")}>
          <button type="button" className={cn(LINK, "justify-self-start leading-5")} onClick={() => (isAll ? choose([], []) : choose(open, change))}>
            {isAll ? "Odznacz wszystko" : "Zaznacz cały odczyt"}
          </button>
          <span aria-hidden="true" className="kk-12 text-center">
            Odczyt
          </span>
          <span aria-hidden="true" className="kk-12 text-center">
            Modyfikacja
          </span>
        </div>
        {modules.map(({ key, label, text, health: isHealth, closed }) => (
          <div key={key} className={ROW}>
            <div>
              <span className={cn("flex items-center gap-2 text-[13.5px] leading-[18px] font-medium", closed && "text-[#52525b]")}>
                {label}
                {isHealth && <span className="kk-12 inline-flex h-4 items-center rounded-[4px] border border-black/10 px-[5px] text-[10px] text-[#52525b]">zdrowie</span>}
              </span>
              <p id={`access-${key}`} className="m-0 text-pretty text-[12.5px] leading-[17px] text-[#52525b]">
                {text}
              </p>
            </div>
            {closed ? (
              <span className="col-span-2 justify-self-center text-[12.5px] text-[#52525b]">Zamknięte</span>
            ) : (
              <>
                <Checkbox
                  className="justify-self-center"
                  aria-label={`${label}: odczyt`}
                  aria-describedby={`access-${key}`}
                  checked={read.includes(key)}
                  onCheckedChange={(on) => (on === true ? choose([...read, key], change) : choose(read.filter((k) => k !== key), change.filter((k) => k !== key)))}
                />
                <Checkbox
                  className="justify-self-center"
                  aria-label={`${label}: modyfikacja`}
                  aria-describedby={`access-${key}`}
                  checked={change.includes(key)}
                  onCheckedChange={(on) => (on === true ? choose(read.includes(key) ? read : [...read, key], [...change, key]) : choose(read, change.filter((k) => k !== key)))}
                />
              </>
            )}
          </div>
        ))}
      </div>
      {health.length > 0 && (
        <ConsentBox
          label={`Zgadzam się, żeby Humaday przekazywał moje dane o zdrowiu z modułów: ${health.map(({ label }) => label).join(", ")} firmie, której AI połączę w programie: OpenAI, Anthropic albo Google.`}
          className="text-[13px] leading-[18px]"
          checked={agreed}
          onChange={(on) => onChange({ ...access, agreed: on })}
          error={isAsked && !agreed && "Zaznacz zgodę albo odznacz moduły ze znakiem „zdrowie”."}
        />
      )}
      <p className="m-0 text-[12.5px] leading-[18px] text-[#62626a]">
        Zaznaczone dane trafią do firmy, której AI odpowiada, i będą podlegać jej zasadom. Haseł i Stron AI nie zobaczy. Usunięcie zawsze potwierdzasz, a zmiany cofniesz przez 30 dni. Rozmowy zapisują się na Twoim koncie Humaday.
      </p>
      {error && <FieldError>{error}</FieldError>}
    </form>
  );
}
