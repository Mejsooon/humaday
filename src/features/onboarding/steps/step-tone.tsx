"use client";

// How the AI talks. Not skippable: one tone is always chosen, and the first one does not push.
import { TONES, TONE_KEYS, type Tone } from "@/features/assistant/memory/tones";
import { HINT, onArrowKeys, RadioTile, StepHeading } from "./parts";

export function StepTone({ tone, onChange, hasAiStep }: { tone: Tone; onChange: (next: Tone) => void; hasAiStep: boolean }) {
  return (
    <div className="flex flex-col gap-[18px]">
      <StepHeading title="Jak AI ma z Tobą rozmawiać?">Zmienia się tylko sposób mówienia. O planie zawsze decydujesz Ty.</StepHeading>
      <div role="radiogroup" aria-label="Sposób rozmowy" onKeyDown={onArrowKeys} className="flex flex-col gap-2.5">
        {TONE_KEYS.map((key) => (
          <RadioTile key={key} checked={tone === key} inTabOrder={tone === key} onSelect={() => onChange(key)} className="items-start gap-3 px-4 py-3.5 hover:bg-[#fbfbfa] [&>i]:mt-0.5">
            <span>
              <b className="block text-[15px] leading-5 font-medium">{TONES[key].label}</b>
              <span className="mt-0.5 block text-[13px] leading-[18px] font-normal text-[#52525b]">{TONES[key].description}</span>
            </span>
          </RadioTile>
        ))}
      </div>
      <p className={HINT}>{hasAiStep ? "Ton zmienisz w każdej chwili w Ustawieniach." : "Usłyszysz to po połączeniu AI. W aplikacjach Claude i ChatGPT ton może być słabszy. Zmienisz go w Ustawieniach."}</p>
    </div>
  );
}
