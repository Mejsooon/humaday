"use client";

import { useState, type KeyboardEvent } from "react";

import type { IsoDate } from "@/components/controls/calendar-math";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays } from "@/features/calendar/view-range";
import { DateField, FERR, FLD, LBL, INPUT, SportDialog, useSave, useUndoToast } from "@/features/sport/sport-dialog";
import { CHIP } from "@/features/today/move-dialog";
import { monthBounds } from "@/features/today/model";
import { cn } from "@/lib/utils";
import { CategoryDialog } from "./category-dialog";
import { addExpense, discardExpense, updateExpense, type ExpenseInput } from "./expense-actions";
import { categoryColor, formatMoney, inMonth, isPickable, parseAmount, type Category, type Expense, type MonthData } from "./model";

const LABEL = cn(LBL, "leading-5");
const DIALOG_CHIP = cn(CHIP, "px-[13px] text-sm font-normal");

export function ExpenseDialog({
  data,
  edit,
  categoryId,
  onClose,
  onSaved,
}: {
  data: MonthData;
  edit?: Expense;
  // chosen for a new one
  categoryId: string | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [amount, setAmount] = useState(edit ? (edit.amount / 100).toFixed(2).replace(".", ",") : "");
  const [description, setDescription] = useState(edit?.description ?? "");
  // The category added in the "+ Nowa" dialog, before the screen refreshes
  const [added, setAdded] = useState<Category | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  // An old entry may still have one of the two categories that nobody picks any more
  const known = data.categories.filter((c) => isPickable(c) || c.id === edit?.categoryId);
  const categories = added && !known.some((c) => c.id === added.id) ? known.flatMap((c) => (c.system === "other" ? [added, c] : [c])) : known;
  const fallback = known.find((c) => c.id === (edit?.categoryId ?? categoryId)) ?? known[0];
  const [pickedId, setPickedId] = useState(fallback?.id ?? "");
  // The chosen category is gone (undo after "+ Nowa"): the default one returns
  const chosenId = categories.some((c) => c.id === pickedId) ? pickedId : (fallback?.id ?? "");
  const [day, setDay] = useState<IsoDate>(edit?.date ?? (data.month < data.today.slice(0, 7) ? monthBounds(data.month).to : data.today));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState("");
  const { pending, save: send } = useSave();
  const undoToast = useUndoToast();

  const parsed = parseAmount(amount);
  const cents = parsed !== null && parsed > 0 ? parsed : null;
  const title = description.trim();
  const noAmount = tried && cents === null;
  const noDescription = tried && title === "";
  const yesterday = addDays(data.today, -1);

  async function save() {
    setTried(true);
    if (cents === null) return document.getElementById("expense-amount")?.focus();
    if (title === "") return document.getElementById("expense-description")?.focus();
    setError("");
    const input: ExpenseInput = { amount: cents, date: day, description: title, categoryId: chosenId };
    const month = day.slice(0, 7);
    const where = month === data.month ? "" : ` · zapisano ${inMonth(month)}${month.slice(0, 4) === data.today.slice(0, 4) ? "" : ` ${month.slice(0, 4)}`}`;
    if (edit) {
      const result = await send(() => updateExpense(edit.id, input));
      if (!result) return;
      if (!result.ok) return setError(result.message);
      const before = "before" in result ? result.before : undefined;
      undoToast(`Zapisano „${title}”${where}`, before && (() => updateExpense(edit.id, before, true)));
      onSaved(edit.id);
    } else {
      const result = await send(() => addExpense(input));
      if (!result) return;
      if (!result.ok) return setError(result.message);
      const { id } = result;
      undoToast(`Wydatek ${formatMoney(cents, data.currency)} · ${title}${where}`, id === undefined ? undefined : () => discardExpense(id));
      if (id !== undefined) onSaved(id);
    }
    onClose();
  }

  const onEnter = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    void save();
  };

  return (
    <>
      <SportDialog
        title={edit ? "Edytuj wydatek" : "Dodaj wydatek"}
        pending={pending}
        onClose={onClose}
        actions={
          <Button className="px-4" disabled={pending} onClick={() => void save()}>
            {edit ? "Zapisz zmiany" : "Dodaj wydatek"}
          </Button>
        }
      >
        <label className={cn(FLD, "flex-none")}>
          <span className={LABEL}>Kwota</span>
          <span className="flex h-[60px] items-center gap-2 rounded-[12px] border border-black/10 bg-white px-4 focus-within:border-[#3f7350] focus-within:shadow-[0_0_0_3px_rgba(63,115,80,.15)] has-aria-invalid:border-[#d92d20] has-aria-invalid:shadow-[0_0_0_3px_rgba(217,45,32,.12)]">
            <Input
              id="expense-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              value={amount}
              aria-invalid={noAmount}
              aria-describedby={noAmount ? "expense-amount-error" : undefined}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={onEnter}
              className="h-auto flex-1 rounded-none border-0 bg-transparent p-0 text-2xl font-semibold tabular-nums shadow-none focus:shadow-none aria-[invalid=true]:focus:shadow-none"
            />
            <span aria-hidden="true" className="text-muted-foreground">
              {data.currency}
            </span>
          </span>
          {noAmount && (
            <span id="expense-amount-error" role="alert" className={FERR}>
              Wpisz kwotę większą od zera, np. 24,50.
            </span>
          )}
        </label>

        <label className={cn(FLD, "flex-none")}>
          <span className={LABEL}>Na co</span>
          <Input
            id="expense-description"
            autoComplete="off"
            maxLength={200}
            placeholder="np. Biedronka"
            value={description}
            aria-invalid={noDescription}
            aria-describedby={noDescription ? "expense-description-error" : undefined}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={onEnter}
            className={cn(INPUT, "font-sans")}
          />
          {noDescription && (
            <span id="expense-description-error" role="alert" className={FERR}>
              Dodaj krótki opis, np. nazwę sklepu.
            </span>
          )}
        </label>

        <div className={cn(FLD, "flex-none")}>
          <span className={LABEL}>Kategoria</span>
          <div className="flex flex-wrap gap-2">
            {/* contents: "+ Nowa" wraps together with the categories */}
            <ToggleGroup type="single" aria-label="Kategoria" value={chosenId} onValueChange={(v) => v && setPickedId(v)} spacing={2} className="contents">
              {categories.map((c) => (
                <ToggleGroupItem key={c.id} value={c.id} className={cn(DIALOG_CHIP, "max-w-full gap-1.5")}>
                  <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: categoryColor(c.color) }} />
                  <span className="truncate">{c.name}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button type="button" variant="outline" className={cn(DIALOG_CHIP, "border-dashed text-[#52525b]")} onClick={() => setAddingCategory(true)}>
              + Nowa
            </Button>
          </div>
          <span className="text-xs leading-4 text-[#52525b]">Subskrypcje dopisują się same, a wydatki z wyjazdu dodasz w Podróżach.</span>
        </div>

        <div className={cn(FLD, "flex-none")}>
          <span className={LABEL}>Data</span>
          <div className="flex items-center gap-2.5">
            <DateField value={day} onChange={setDay} today={data.today} weekStart={data.weekStart} shortcuts={[]} min="2000-01-01" max={data.today} />
            <ToggleGroup type="single" aria-label="Szybki wybór daty" value={day} onValueChange={(v) => v && setDay(v)} spacing={2}>
              <ToggleGroupItem value={data.today} className={DIALOG_CHIP}>Dziś</ToggleGroupItem>
              <ToggleGroupItem value={yesterday} className={DIALOG_CHIP}>Wczoraj</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        {error && (
          <p role="alert" className={cn(FERR, "flex-none")}>
            {error}
          </p>
        )}
      </SportDialog>
      {addingCategory && (
        <CategoryDialog
          data={data}
          onClose={() => setAddingCategory(false)}
          onSaved={(c) => {
            setAdded(c);
            setPickedId(c.id);
          }}
        />
      )}
    </>
  );
}
