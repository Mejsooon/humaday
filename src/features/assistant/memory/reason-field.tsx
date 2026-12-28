"use client";

// "Po co Ci to?" in the dialogs of a new habit and a new project. The answer becomes a goal linked with it.
import { useId } from "react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { useHealthConsent } from "@/features/health/health-gate";
import { FLD, INPUT, LBL } from "@/features/sport/sport-dialog";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import { forgetMemory, saveGoal } from "../actions";
import { useAsk } from "../ask/ask-provider";
import { MAX_GOAL_CHARS, type GoalInput } from "./goals";

// Nothing without the assistant or without the consent to health data, because then nothing of it can be saved
export function ReasonField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const hasAssistant = useAsk()?.inClaude === false;
  const hasHealth = useHealthConsent();
  if (!hasAssistant || !hasHealth) return null;
  return (
    <div className={cn(FLD, "flex-none")}>
      <label htmlFor={id} className={LBL}>
        Po co Ci to? · nieobowiązkowe
      </label>
      <Input id={id} className={cn(INPUT, "font-sans")} placeholder="Jednym zdaniem, asystent weźmie to pod uwagę" autoComplete="off" maxLength={MAX_GOAL_CHARS} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

// The id of the new goal, null when there is nothing to save. The habit or the project is stored already, so a failure is only told.
export async function saveReason({ text, reason, ...goal }: Pick<GoalInput, "area" | "linkKind" | "linkId" | "targetOn"> & { text: string; reason: string }): Promise<string | null> {
  if (!reason.trim()) return null;
  const result = await saveGoal(null, { ...goal, text: text.slice(0, MAX_GOAL_CHARS), reason, targetAmount: null, isMain: false }, goal.linkKind === "habit" ? "habit" : "project").catch(() => null);
  if (!result?.ok) toast.error(`Powód się nie zapisał. ${result?.message ?? "Dodasz go w Ustawieniach asystenta."}`);
  return result?.id ?? null;
}

// The goal goes only together with the thing it was written for
export async function undoBoth(undo: () => Promise<ActionResult>, goalId: string | null): Promise<ActionResult> {
  const result = await undo();
  return result.ok && goalId ? forgetMemory(goalId) : result;
}
