import { File as FileIcon, X } from "lucide-react";

import { cn } from "@/lib/utils";

type Chip = { id: string; name: string; note: string; isRejected?: boolean };

// onRemove: only before the question is sent
export const FileChips = ({ label, files, onRemove, className }: { label: string; files: Chip[]; onRemove?: (id: string) => void; className?: string }) => (
  <ul aria-label={label} className={cn("m-0 flex list-none flex-wrap gap-1.5 p-0", className)}>
    {files.map(({ id, name, note, isRejected }) => (
      <li
        key={id}
        className={cn(
          "flex min-h-10 max-w-[260px] min-w-0 items-center gap-2 rounded-lg border border-[#ececea] py-1 pl-2.5",
          onRemove ? "bg-[#fafaf9] pr-1" : "bg-white pr-3",
          isRejected && "max-w-full border-[#f0c9c4] bg-[#fdf5f4]",
        )}
      >
        <FileIcon size={16} aria-hidden="true" className="flex-none text-[#6b6b73]" />
        <span className="min-w-0 flex-1">
          <b title={name} className="block truncate text-[13px] leading-[18px] font-medium">
            {name}
          </b>
          <small role={isRejected ? "alert" : undefined} className={cn("block text-xs leading-4", isRejected ? "text-[#b42318]" : "text-muted-foreground")}>
            {note}
          </small>
        </span>
        {onRemove && (
          <button type="button" aria-label={`Usuń plik: ${name}`} title="Usuń plik" onClick={() => onRemove(id)} className="grid size-7 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-[#52525b] outline-none hover:bg-black/5 hover:text-foreground focus-visible:shadow-focus">
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </li>
    ))}
  </ul>
);
