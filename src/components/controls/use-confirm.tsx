"use client";

import { useState, type ComponentProps } from "react";

import { ConfirmDialog } from "./confirm-dialog";

type Question = Omit<ComponentProps<typeof ConfirmDialog>, "open" | "onOpenChange">;

// `confirm` asks the question, and the screen renders `confirmDialog`
export function useConfirm() {
  const [question, setQuestion] = useState<Question | null>(null);
  return {
    confirm: setQuestion as (question: Question) => void,
    confirmDialog: question && (
      <ConfirmDialog
        open
        {...question}
        onOpenChange={(open) => !open && setQuestion(null)}
        onConfirm={() => {
          setQuestion(null);
          void question.onConfirm();
        }}
      />
    ),
  };
}
