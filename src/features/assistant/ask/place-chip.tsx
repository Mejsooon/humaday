import type { AskAbout } from "../ask-about";
import { SOURCES } from "../sources";

// Above a question that was asked about a place on the screen
export const PlaceChip = ({ about: { module, label, detail } }: { about: AskAbout }) => (
  <span title={detail} className="inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-[5px] bg-[#eef4ef] px-2 text-[12.5px] font-medium text-[#1d3527]">
    <i aria-hidden="true" className="size-[7px] flex-none rounded-[2px]" style={{ background: SOURCES[module].color }} />
    <b className="truncate font-medium">{label}</b>
  </span>
);
