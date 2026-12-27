// The answers of the first screens of the phone (mockup MOnb): a closed list, so nothing typed goes this way
import { z } from "zod";

import type { GoalArea } from "./goals";

export const ONBOARDING_TOPICS = {
  training: { text: "Regularnie trenować", area: "sport", reasons: ["dla zdrowia", "dla energii", "dla spokojnej głowy", "dla konkretnego celu"] },
  learning: { text: "Regularnie się uczyć", area: "learn", reasons: ["dla lepszej pracy", "dla egzaminu", "z ciekawości", "dla konkretnego celu"] },
  project: { text: "Pracować nad własnym projektem", area: "projects", reasons: ["żeby mieć coś swojego", "dla zarobku", "dla nowych umiejętności", "żeby to domknąć"] },
  reading: { text: "Regularnie czytać", area: "learn", reasons: ["dla odpoczynku", "dla wiedzy", "żeby odłożyć telefon", "dla przyjemności"] },
} as const satisfies Record<string, { text: string; area: GoalArea; reasons: readonly [string, string, string, string] }>;
// null = "Różnie", which says nothing
export const HARDEST = { morning: "Rano najtrudniej to zmieścić", day: "W środku dnia najtrudniej to zmieścić", evening: "Wieczorem najtrudniej to zmieścić", varies: null } as const;

export const onboardingSchema = z.object({
  topic: z.enum(Object.keys(ONBOARDING_TOPICS) as [keyof typeof ONBOARDING_TOPICS, ...(keyof typeof ONBOARDING_TOPICS)[]]),
  reason: z.int().min(0).max(3),
  hardest: z.enum(Object.keys(HARDEST) as [keyof typeof HARDEST, ...(keyof typeof HARDEST)[]]),
});
export type OnboardingAnswers = z.infer<typeof onboardingSchema>;
