import "server-only";

import { MODEL_KEYS, type ModelKey } from "../models";
import { isMock } from "./mock-model";

const hasKey: Record<ModelKey, () => boolean> = {
  sonnet: () => Boolean(process.env.ANTHROPIC_API_KEY),
  terra: () => Boolean(process.env.AI_GATEWAY_API_KEY),
};

// Those that have a key here. Without any nobody can answer.
export const modelsOn = (): ModelKey[] => MODEL_KEYS.filter((key) => isMock() || hasKey[key]());
export const isAssistantOn = () => modelsOn().length > 0;
