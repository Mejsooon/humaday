// The model chosen in this browser. It goes along with every question; the phone has no choice yet.
import { useSyncExternalStore } from "react";

import { MODEL_KEYS, type ModelKey } from "./models";

const STORAGE_KEY = "humaday:model-asystenta";
const listeners = new Set<() => void>();
// Also when localStorage does not work: the choice then holds until the page is closed
let chosen: ModelKey | null = null;

export function chosenModel(): ModelKey | undefined {
  try {
    chosen ??= MODEL_KEYS.find((key) => key === localStorage.getItem(STORAGE_KEY)) ?? null;
  } catch {}
  return chosen ?? undefined;
}

export function chooseModel(key: ModelKey): void {
  chosen = key;
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Of the models that are on, as the server picks it: a choice whose key is gone does not count
export function useChosenModel(models: ModelKey[]): ModelKey {
  const model = useSyncExternalStore(subscribe, chosenModel, () => undefined);
  return models.find((key) => key === model) ?? models[0];
}
