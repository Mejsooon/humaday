// The models that a person can choose in the conversation. The first one answers when nothing is chosen.
export const MODEL_KEYS = ["sonnet", "terra"] as const;
export type ModelKey = (typeof MODEL_KEYS)[number];
export const MODELS: Record<ModelKey, { name: string; description: string }> = {
  sonnet: { name: "Sonnet 5.6", description: "Od Anthropic, domyślny" },
  terra: { name: "Terra", description: "Od OpenAI, tańszy" },
};
