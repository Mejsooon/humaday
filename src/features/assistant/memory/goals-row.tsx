import Link from "next/link";

import { ASSISTANT_SETTINGS_HREF } from "../settings-href";
import type { UsedGoal } from "./goal-tools";

// Which goals the advice was made from
export function GoalsRow({ goals }: { goals: UsedGoal[] }) {
  const names = goals.map(({ text }) => `cel „${text}”`);
  return (
    <p className="m-0 text-[12.5px] leading-[18px] break-words text-muted-foreground">
      {`Wzięte pod uwagę: ${[names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" i ")} · `}
      <Link href={`${ASSISTANT_SETTINGS_HREF}#cele`} className="rounded-sm font-medium text-[#2f5239] underline-offset-2 outline-none hover:underline focus-visible:shadow-focus">
        {goals.length > 1 ? "Pokaż cele" : "Pokaż cel"}
      </Link>
    </p>
  );
}
