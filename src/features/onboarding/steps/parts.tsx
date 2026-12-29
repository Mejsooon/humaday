import type { ReactNode } from "react";

export const INPUT =
  "h-9 w-full min-w-0 rounded-[6px] border border-black/10 bg-white px-3 text-sm text-[#18181b] shadow-xs outline-none placeholder:text-[#6b6b73] focus:border-[#a1a1aa] focus:shadow-[0_0_0_3px_rgba(24,24,27,.06)] aria-invalid:border-[#d92d20] aria-invalid:shadow-[0_0_0_3px_rgba(217,45,32,.12)]";

export const CHIP =
  "inline-flex h-8 cursor-pointer items-center rounded-[6px] border border-black/10 bg-white px-2.5 text-[13px] font-medium whitespace-nowrap text-[#3f3f46] shadow-[0_1px_2px_rgba(0,0,0,.04)] outline-none hover:bg-[#f6f6f6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3f7350] aria-pressed:border-selected aria-pressed:bg-selected aria-pressed:text-selected-foreground aria-checked:border-selected aria-checked:bg-selected aria-checked:text-selected-foreground";

export function StepHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="m-0 font-[family-name:var(--font-dm-sans)] text-[34px] leading-[38px] font-medium tracking-[-.035em]">{title}</h1>
      <p className="m-0 text-sm leading-5 text-[#52525b]">{children}</p>
    </div>
  );
}
