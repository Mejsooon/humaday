"use client";

// A recurring block asks about the scope. A one-off one goes to the Trash without a question.
import { formatClockTime } from "@/lib/time/timezones";
import type { Occurrence, Recurrence } from "./occurrences";
import { repeatsText } from "./recurrence-text";
import { ScopeDialog } from "./scope-dialog";
import type { Scope } from "./scope";

export function DeleteBlockDialog({
  occurrence: o,
  recurrence,
  clock,
  onPick,
  onCancel,
}: {
  occurrence: Occurrence;
  recurrence: Recurrence;
  clock: "24" | "12";
  onPick: (scope: Scope) => void;
  onCancel: () => void;
}) {
  const end = o.startMin + o.durationMin;
  return (
    <ScopeDialog
      intent="delete"
      subtitle={`„${o.title}” powtarza się ${repeatsText(recurrence)}.`}
      // The key holds the original date of the occurrence (the block may have been moved)
      date={o.key.slice(o.blockId.length + 1)}
      timeLabel={`${formatClockTime(Math.floor(o.startMin / 60), o.startMin % 60, clock)}–${formatClockTime(Math.floor(end / 60), end % 60, clock)}`}
      onPick={onPick}
      onCancel={onCancel}
    />
  );
}
