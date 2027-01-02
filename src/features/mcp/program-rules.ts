import type { AnswerDetails } from "@/features/assistant/load-conversations";
import type { UsedSource } from "@/features/assistant/memory/goals";

export type Taken = { ok: true; day: string } | { ok: false; reason: "closed" | "ended" | "day" };

// What is different when the person talks to their AI in our desktop app. Every call belongs to one answer that is being
// written: once it has ended, nothing is read or changed for it.
export type ProgramRules = {
  conversationId: string;
  messageId: string;
  take: (kind: "read" | "change") => Promise<Taken>;
  // Of a request that has changed nothing. day: from take
  returnChange: (day: string) => Promise<void>;
  // Saves with the answer what it was given. false = it has ended, so nothing may be handed over
  note: (sources: readonly UsedSource[], counts?: AnswerDetails["counts"]) => Promise<boolean>;
};
