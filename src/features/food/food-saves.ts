// Saves of Food: the change shows at once on every Food screen and the save runs in the background. One queue for all
// of it, because the parts need each other: a new product goes to the plate or a recipe, and a deleted recipe takes its
// planned meals along. So a new product does not set `creates`: its refusal would drop unrelated later changes.
import { toast } from "sonner";

import type { ActionResult } from "@/lib/action-result";
import { afterSaves, save, useSaves } from "@/lib/saves";
import { guessAisle } from "./library";
import type { FoodData, Product, Recipe } from "./model";
import { deleteProduct, saveProduct } from "./product-actions";
import { deleteRecipe, saveRecipe, toggleFavorite } from "./recipe-actions";
import type { ProductInput, RecipeInput } from "./schemas";

const SCOPE = "food";
type Change = (d: FoodData) => FoodData;

export const useFoodSaves = (server: FoodData) => useSaves(SCOPE, server, server);

export const saveFood = <R extends ActionResult>(change: Change, send: () => Promise<R>, onSaved?: (result: Extract<R, { ok: true }>) => void, deletes = false) =>
  save<FoodData, R>({ scope: SCOPE, key: SCOPE, deletes, change, send, onSaved });

// ---------- products ----------

const toProduct = (id: string, { name, unit, kcal, p, f, c, measure, weight, aisle }: ProductInput, rest: Pick<Product, "libraryKey" | "aisle" | "createdAt">): Product => ({
  id,
  name,
  unit,
  per100: { kcal, p, f, c },
  measure: measure as Product["measure"],
  weight,
  ...rest,
  aisle: aisle ?? rest.aisle,
});

// The first change of a library product makes a row of the user's own, unless there is one already
const putProduct = (product: Product): Change => (d) => {
  const old = d.products.find((p) => p.id === product.id || (product.libraryKey !== null && p.libraryKey === product.libraryKey));
  const next = old ? { ...product, id: old.id, createdAt: old.createdAt } : product;
  return { ...d, products: [...d.products.filter((p) => p !== old), next], gone: { ...d.gone, products: d.gone.products.filter((p) => p.id !== next.id) } };
};
const dropProduct = (id: string): Change => (d) => ({ ...d, products: d.products.filter((p) => p.id !== id) });

// product: null = new. Returns the id, known before the save.
export function saveProductChange(product: Product | null, input: ProductInput): string {
  const newId = product && !product.id.startsWith("lib:") ? undefined : crypto.randomUUID();
  const id = newId ?? product!.id;
  const rest = {
    libraryKey: product?.libraryKey ?? null,
    aisle: product?.aisle ?? guessAisle(input.name),
    createdAt: product?.createdAt ?? new Date().toISOString(),
  };
  void saveFood(putProduct(toProduct(id, input, rest)), () => saveProduct(product?.id ?? null, input, newId));
  return id;
}

export function removeProduct(product: Product) {
  void saveFood(
    (d) => ({ ...dropProduct(product.id)(d), gone: { ...d.gone, products: [...d.gone.products.filter((p) => p.id !== product.id), product] } }),
    () => deleteProduct(product.id),
    // The product stays on the list, so the screen does not show what is gone
    () => product.libraryKey && toast(`Usunięto Twoją wersję produktu: ${product.name} · wraca wersja z biblioteki`),
    true,
  );
}

// ---------- recipes ----------

const patchRecipe = (id: string, patch: Partial<Recipe>): Change => (d) => ({ ...d, recipes: d.recipes.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

export const isPlanned = (d: FoodData, recipeId: string) => (e: FoodData["entries"][number]) => e.recipeId === recipeId && e.status !== "eaten" && e.date >= d.today;
const dropRecipe = (id: string): Change => (d) => {
  const planned = isPlanned(d, id);
  return {
    ...d,
    recipes: d.recipes.filter((r) => r.id !== id),
    gone: { ...d.gone, recipes: [...d.gone.recipes.filter((r) => r.id !== id), ...d.recipes.filter((r) => r.id === id)] },
    entries: d.entries.filter((e) => !planned(e)),
  };
};

// The database gives a new recipe its id, so the dialog waits for the answer. A product still on its way goes first.
export const createRecipe = (input: RecipeInput) => afterSaves(SCOPE, () => saveRecipe(null, input));

export const saveRecipeChange = (id: string, input: RecipeInput) => void saveFood(patchRecipe(id, input), () => saveRecipe(id, input));

export const flipFavorite = ({ id, favorite }: Recipe) => void saveFood(patchRecipe(id, { favorite: !favorite }), () => toggleFavorite(id, !favorite));

export const removeRecipe = (id: string) => void saveFood(dropRecipe(id), () => deleteRecipe(id), undefined, true);
