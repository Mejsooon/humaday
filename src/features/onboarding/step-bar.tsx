import { cn } from "@/lib/utils";

// onSelect: null = this step cannot be opened from here
export function StepBar({ names, current, onSelect }: { names: string[]; current: number; onSelect?: (step: number) => (() => void) | null }) {
  return (
    <ol aria-label="Postęp" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }} className="m-0 grid flex-none list-none gap-1.5 p-0">
      {names.map((name, i) => {
        const n = i + 1;
        const go = onSelect?.(n) ?? null;
        return (
          <li key={n} aria-current={n === current ? "step" : undefined} className="min-w-0">
            <button
              type="button"
              aria-label={`Krok ${n}: ${name}`}
              disabled={!go}
              onClick={go ?? undefined}
              className="flex w-full cursor-pointer flex-col gap-2 rounded-[2px] border-0 bg-transparent p-0 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#3f7350] disabled:cursor-default"
            >
              <span className={cn("block h-1 w-full rounded-[1px] transition-colors duration-[400ms]", n === current ? "bg-[#18181b]" : n < current ? "bg-[#3f7350]" : "bg-[#e7e7e4]")} />
              <span className={cn("kk-12 truncate", n === current ? "text-[#18181b]" : n < current && "text-[#2f5239]")}>{name}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
