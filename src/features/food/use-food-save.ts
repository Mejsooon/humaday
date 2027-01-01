"use client";

// Saving the plate, plan and shopping: the screen changes at once, saves go in order, and the toast has "Cofnij".
import { useMemo, useRef } from "react";
import { toast } from "sonner";

import { savedToast } from "@/lib/saves";
import { changeEntries, setShopping, undoEntries, undoShopping } from "./entry-actions";
import { saveFood, useFoodSaves } from "./food-saves";
import { allProducts, applyOps, foodIndex, type EntryOp, type FoodData } from "./model";
import type { ShoppingState } from "./shopping";

const compute = (d: FoodData, ops: EntryOp[], now: string) =>
  applyOps(d.entries, ops, { today: d.today, weekStart: d.weekStart, index: foodIndex({ ...d, products: allProducts(d.products) }), now, newId: () => crypto.randomUUID() });

// `data`: data with the changes still being saved applied. `library`: the user's products and the rest of the library.
export function useFoodSave(serverData: FoodData) {
  const data = useFoodSaves(serverData);
  const library = useMemo(() => allProducts(data.products), [data.products]);
  const index = useMemo(() => foodIndex({ ...data, products: library }), [data, library]);

  // The key of the last action while it runs: a second click on the same thing is dropped, but "zjedz – cofnij – zjedz"
  // saves in full
  const lastKey = useRef("");
  async function once(key: string, run: () => Promise<boolean>) {
    if (lastKey.current === key) return false;
    lastKey.current = key;
    const saved = await run();
    if (lastKey.current === key) lastKey.current = "";
    return saved;
  }

  return {
    data,
    library,
    index,
    // text null = no toast. false = not saved (the message was already shown).
    save(ops: EntryOp[], text: string | null): Promise<boolean> {
      const opsWithIds = ops.map((o) => (o.op === "add" || o.op === "duplicate" ? { ...o, newId: crypto.randomUUID() } : o));
      const now = new Date().toISOString();
      const result = compute(data, opsWithIds, now);
      if (!result.ok) {
        toast.error(result.message);
        return Promise.resolve(false);
      }
      const touched = new Set([...result.upsert.map((e) => e.id), ...result.remove]);
      const before = data.entries.filter((e) => touched.has(e.id));
      return once(JSON.stringify(ops), () =>
        saveFood(
          (d) => {
            const next = compute(d, opsWithIds, now);
            return next.ok ? { ...d, entries: next.entries } : d;
          },
          () => changeEntries(opsWithIds),
          ({ undo }) => {
            if (text === null) return;
            // Nothing to undo = a repeated save whose first answer was lost
            const canUndo = undo.upsert.length > 0 || undo.remove.length > 0;
            // One message at a time: "Cofnij" from an older one would overwrite a newer change
            savedToast(text, canUndo ? () => saveFood((d) => ({ ...d, entries: [...d.entries.filter((e) => !touched.has(e.id)), ...before] }), () => undoEntries(undo)) : undefined, "food");
          },
        ),
      );
    },
    shop(productId: string, shop: { atHome?: boolean; boughtQty?: number }, text: string | null): Promise<boolean> {
      const boughtAt = shop.boughtQty ? new Date().toISOString() : null;
      const put = (next: (old: ShoppingState) => ShoppingState) => (d: FoodData) => {
        const old = d.shopping.find((s) => s.productId === productId) ?? { productId, atHome: false, boughtQty: 0, boughtAt: null };
        return { ...d, shopping: [...d.shopping.filter((s) => s !== old), next(old)] };
      };
      return once(JSON.stringify([productId, shop]), () =>
        saveFood(
          put((old) => ({ ...old, ...shop, ...(shop.boughtQty !== undefined && { boughtAt }) })),
          () => setShopping(productId, shop),
          ({ undo }) => text !== null && savedToast(text, () => saveFood(put(() => ({ ...undo, productId })), () => undoShopping(undo)), "food"),
        ),
      );
    },
  };
}
