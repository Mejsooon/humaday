"use client";

// The "Odżywianie / przepisy" screen (CMNutritionRecipes): four numbers, recipes, products, the sheet and dialogs;
// recently added under a button.
import { useCallback, useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { useConfirm } from "@/components/controls";
import { KpiRow, type Kpi } from "@/components/kpi-row";
import { Button } from "@/components/ui/button";
import { inMonth } from "@/features/money/model";
import { plPlural } from "@/features/sport/model";
import { cn } from "@/lib/utils";
import { flipFavorite, isPlanned, removeRecipe } from "./food-saves";
import { FoodPage, ENTRANCE } from "./food-ui";
import { dayTarget, recipeMacro, type FoodData, type FoodIndex, type Product, type Recipe } from "./model";
import { ProductDialog } from "./product-dialog";
import { ProductsTable } from "./products-table";
import { RecentPanel } from "./recent-panel";
import { RecipeDialog } from "./recipe-dialog";
import { RecipeSheet } from "./recipe-sheet";
import { RecipesTable } from "./recipes-table";
import { ToTodayDialog, type TodayPick } from "./to-today-dialog";
import { useFoodSave } from "./use-food-save";

const PATH = "/odzywianie/przepisy";

type OpenDialog = { kind: "recipe"; recipe: Recipe | null } | { kind: "product"; product: Product | null; name?: string } | { kind: "today"; pick: TodayPick };

const word = (name: string) => name.split(" ")[0];

function recipesReadout(data: FoodData, index: FoodIndex): Kpi[] {
  const { recipes } = data;
  const favorites = recipes.filter((r) => r.favorite);
  const [first, second] = recipes.filter((r) => r.cooked > 0).sort((a, b) => b.cooked - a.cooked);
  const byTime = [...recipes].sort((a, b) => a.timeMin - b.timeMin);
  const average = (n: number[]) => (n.length ? n.reduce((a, b) => a + b, 0) / n.length : null);
  const protein = average(recipes.map((r) => recipeMacro(r, index.products).p));
  const time = average(recipes.map((r) => r.timeMin));
  const dayProtein = dayTarget(data, data.today).p;
  const mealProtein = dayProtein ? Math.round(dayProtein / 4) : null;
  const month = inMonth(data.today.slice(0, 7));
  return [
    {
      name: "Przepisy",
      value: String(recipes.length),
      text: favorites.length ? plPlural(favorites.length, "ulubiony", "ulubione", "ulubionych") : "bez ulubionych",
      tip: { rows: [], note: "Kcal i makro liczą się same ze składników." },
    },
    {
      name: "Najczęściej jedzone",
      value: first ? word(first.name) : "—",
      text: first ? `${plPlural(first.cooked, "raz", "razy", "razy")} ${month}` : "jeszcze nic",
      tip: { rows: second ? [["Drugie", `${word(second.name)}, ${plPlural(second.cooked, "raz", "razy", "razy")}`]] : [], note: "Liczymy posiłki odhaczone jako zjedzone na Dziś." },
    },
    {
      name: "Średnio białka w porcji",
      value: protein === null ? "—" : `${Math.round(protein)} g`,
      text: mealProtein ? `cel na posiłek ${mealProtein} g` : "cel po podaniu wagi",
      tip: { rows: dayProtein ? [["Cel dzienny białka", `${dayProtein} g`]] : [], note: "Średnia ze wszystkich przepisów, na 1 porcję." },
    },
    {
      name: "Średni czas przygotowania",
      value: time === null ? "—" : `${Math.round(time)} min`,
      text: time === null ? "brak przepisów" : `od ${byTime[0].timeMin} do ${byTime.at(-1)!.timeMin} min`,
      tip: { rows: time === null ? [] : [["Najszybszy", word(byTime[0].name)]], note: "Czas z przepisu, bez czekania na piekarnik." },
    },
  ];
}

export function RecipesView({ data: serverData, openRecipe = null, openNew = false }: { data: FoodData; openRecipe?: string | null; openNew?: boolean }) {
  const { data, library, index, save } = useFoodSave(serverData);
  const { replace } = useRouter();
  const { recipes } = data;

  const [panelId, setPanelId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  // New recipe and product to highlight
  const [addedRecipe, setAddedRecipe] = useState<string | null>(null);
  const [addedProduct, setAddedProduct] = useState<string | null>(null);

  // `?przepis=<id>` and `?nowy=1`, also when the address changes on an open screen; "Wstecz" closes the sheet from the
  // address
  /* eslint-disable react-hooks/set-state-in-effect -- the address opens the dialog, and the hidden screen (Activity) closes it in its cleanup */
  useLayoutEffect(() => {
    if (openRecipe) setPanelId(openRecipe);
    if (openNew) setDialog({ kind: "recipe", recipe: null });
    return () => setPanelId((id) => (id === openRecipe ? null : id));
  }, [openRecipe, openNew]);
  useLayoutEffect(
    () => () => {
      setPanelId(null);
      setDialog(null);
    },
    [],
  );
  /* eslint-enable react-hooks/set-state-in-effect */

  const clearUrl = () => (openRecipe !== null || openNew) && replace(PATH, { scroll: false });
  const closeSheet = () => {
    setPanelId(null);
    clearUrl();
  };
  const closeDialog = () => {
    setDialog(null);
    if (openNew) clearUrl();
  };
  const newRecipe = () => setDialog({ kind: "recipe", recipe: null });
  const productToToday = useCallback((product: Product) => setDialog({ kind: "today", pick: { product } }), [setDialog]);
  const editProduct = useCallback((product: Product) => setDialog({ kind: "product", product }), [setDialog]);

  const panel = recipes.find((r) => r.id === panelId);

  const { confirm, confirmDialog } = useConfirm();
  // The trash does not give back the planned meals
  const askToRemove = ({ id, name }: Recipe) => {
    const planned = data.entries.filter(isPlanned(data, id)).length;
    const remove = () => {
      closeSheet();
      removeRecipe(id);
    };
    if (planned === 0) return remove();
    confirm({
      title: `Usunąć przepis „${name}”?`,
      description: `Trafi do Kosza na 30 dni. Z planu na stałe ${plPlural(planned, "zniknie", "znikną", "zniknie").split(" ")[1]} ${plPlural(planned, "niezjedzony posiłek", "niezjedzone posiłki", "niezjedzonych posiłków")}.`,
      confirmLabel: "Usuń przepis",
      onConfirm: remove,
    });
  };

  return (
    <>
      <FoodPage
        view="recipes"
        kicker="przepisy i produkty"
        panels={<RecentPanel data={data} addedId={addedRecipe ?? addedProduct} />}
        action={
          <span className="flex items-center gap-2">
            <Button variant="outline" className="gap-1.5 border-black/10 bg-white has-[>svg]:px-4" onClick={() => setDialog({ kind: "product", product: null })}>
              <Plus aria-hidden="true" className="size-[15px]" />
              Nowy produkt
            </Button>
            <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={newRecipe}>
              <Plus aria-hidden="true" className="size-[15px]" />
              Nowy przepis
            </Button>
          </span>
        }
      >
        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow items={recipesReadout(data, index)} label="Podsumowanie bazy" />
        </div>
        <RecipesTable
          recipes={recipes}
          index={index}
          addedId={addedRecipe}
          onOpen={(r) => setPanelId(r.id)}
          onFavorite={flipFavorite}
          onToday={(recipe) => setDialog({ kind: "today", pick: { recipe } })}
          onNew={newRecipe}
        />
        <ProductsTable
          library={library}
          recipes={recipes}
          addedId={addedProduct}
          onToday={productToToday}
          onEdit={editProduct}
          onNew={(name) => setDialog({ kind: "product", product: null, name })}
        />
      </FoodPage>

      {panel && (
        <RecipeSheet
          key={panel.id}
          data={data}
          index={index}
          recipe={panel}
          onFavorite={() => flipFavorite(panel)}
          onEdit={() => setDialog({ kind: "recipe", recipe: panel })}
          onDelete={() => askToRemove(panel)}
          onAdd={(op, text) => void save([op], text)}
          onClose={closeSheet}
        />
      )}
      {dialog?.kind === "recipe" && (
        <RecipeDialog data={data} library={library} index={index} recipe={dialog.recipe} onClose={closeDialog} onSaved={(id) => !dialog.recipe && setAddedRecipe(id)} />
      )}
      {dialog?.kind === "product" && (
        <ProductDialog data={data} library={library} product={dialog.product} name={dialog.name} onClose={closeDialog} onSaved={(p) => !dialog.product && setAddedProduct(p.id)} />
      )}
      {dialog?.kind === "today" && <ToTodayDialog data={data} index={index} pick={dialog.pick} onSave={(op, text) => void save([op], text)} onClose={closeDialog} />}
      {confirmDialog}
    </>
  );
}
