import { cn } from "@/lib/utils";
import type { AiInfo } from "./ai-info";

export const AiTile = ({ ai, small }: { ai: AiInfo; small?: boolean }) => (
  <i aria-hidden="true" className={cn("grid flex-none place-items-center font-mono leading-none font-semibold not-italic", small ? "size-[22px] rounded-md text-[9.5px]" : "size-9 rounded-lg text-xs")} style={{ color: ai.color, background: ai.background }}>
    {ai.short}
  </i>
);
