"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { plPlural } from "@/features/sport/model";
import { BTN, SportDialog } from "@/features/sport/sport-dialog";

export function DeleteHabitDialog({
  name,
  checks,
  notes,
  blockTitle,
  consent = false,
  onArchive,
  onDelete,
  onClose,
}: {
  name: string;
  checks: number;
  notes?: number;
  blockTitle?: string;
  // Archive: deleting is possible only after ticking the consent box
  consent?: boolean;
  // Missing = the habit is already archived
  onArchive?: () => void;
  // Closing after it is up to the screen: the details leave for the list
  onDelete: () => void;
  onClose: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const blocked = consent && !agreed;

  return (
    <SportDialog
      alert
      closable
      title={`Usunąć nawyk „${name}”${consent ? " na zawsze" : ""}?`}
      description={[
        consent
          ? `Zniknie historia: ${plPlural(checks, "odhaczenie", "odhaczenia", "odhaczeń")} i wszystkie notatki. Tego nie da się cofnąć.`
          : `Trafi do Kosza razem z historią: ${plPlural(checks, "odhaczenie", "odhaczenia", "odhaczeń")} i notatki${notes === undefined ? "" : ` (${notes})`}. Przywrócisz go przez 30 dni.`,
        blockTitle && `Zadanie zniknie z bloku ${blockTitle}.`,
        onArchive && "Jeśli chcesz tylko przestać go śledzić, wybierz Archiwizuj.",
      ]
        .filter(Boolean)
        .join(" ")}
      onClose={onClose}
      actions={
        <>
          {onArchive && (
            <Button
              variant="outline"
              className={BTN}
              onClick={() => {
                onArchive();
                onClose();
              }}
            >
              Archiwizuj
            </Button>
          )}
          <Button
            variant="destructive"
            className="bg-[#b42318] px-4 text-white hover:bg-[#9a1c12] aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:hover:bg-[#b42318]"
            aria-disabled={blocked || undefined}
            onClick={() => !blocked && onDelete()}
          >
            {consent ? "Usuń na zawsze" : "Usuń nawyk"}
          </Button>
        </>
      }
    >
      {consent && (
        <label className="-mt-2.5 -mb-[18px] flex min-h-10 cursor-pointer items-center gap-3 self-start text-[13px] leading-5">
          <Checkbox
            checked={agreed}
            onCheckedChange={(v) => setAgreed(v === true)}
            className="size-5 shadow-none data-[state=checked]:border-[#b42318] data-[state=checked]:bg-[#b42318]"
          />
          Rozumiem, historia zniknie
        </label>
      )}
    </SportDialog>
  );
}
