"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FERR, FLD, LBL, INPUT, SportDialog, useSave, useUndoToast } from "@/features/sport/sport-dialog";
import { CHIP } from "@/features/today/move-dialog";
import { cn } from "@/lib/utils";
import { deleteCategory, restoreCategory, saveCategory, undoCategory } from "./expense-actions";
import { CATEGORY_COLORS, categoryColor, expensesText, freeColor, isPickable, type Category, type MonthData } from "./model";

const LABEL = cn(LBL, "leading-5");
const HINT = "text-xs leading-4 text-[#52525b]";
const SYSTEM_HINT = {
  trip: "Stała kategoria: zasilają ją wyjazdy z Podróży.",
  fixed: "Stała kategoria: zasilają ją subskrypcje.",
  other: "Stała kategoria na wydatki, które nigdzie nie pasują.",
};

export function CategoryDialog({
  data,
  category,
  onClose,
  onSaved,
}: {
  data: Pick<MonthData, "categories" | "counts">;
  category?: Category;
  onClose: () => void;
  // The whole category, because the screen gets it only after a data refresh
  onSaved?: (c: Category) => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState(() => category?.color ?? freeColor(data.categories));
  const [moving, setMoving] = useState(false);
  const [targetId, setTargetId] = useState(data.categories.find((c) => c.system === "other")?.id ?? "");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState("");
  const { pending, save: send } = useSave();
  const undoToast = useUndoToast();

  const system = category?.system ?? null;
  const trimmed = name.trim();
  const taken = data.categories.some((c) => c.id !== category?.id && c.name.trim().toLowerCase() === trimmed.toLowerCase());
  const nameError = tried && (trimmed === "" || taken);
  // From all months, not only the viewed one
  const n = category ? (data.counts[category.id] ?? 0) : 0;

  async function save() {
    setTried(true);
    if (trimmed === "" || taken) return document.getElementById("category-name")?.focus();
    setError("");
    const result = await send(() => saveCategory({ id: category?.id, name: trimmed, color }));
    if (!result) return;
    if (!result.ok) return setError(result.message);
    const undo = "undo" in result ? result.undo : undefined;
    undoToast(`${category ? "Zapisano" : "Dodano"} kategorię „${trimmed}”`, undo === undefined ? undefined : () => undoCategory(undo));
    if (result.id !== undefined) onSaved?.({ id: result.id, name: trimmed, color, system });
    onClose();
  }

  async function remove(c: Category) {
    setError("");
    const result = await send(() => deleteCategory(c.id, targetId));
    if (!result) return;
    if (!result.ok) return setError(result.message);
    const moved = "moved" in result ? result.moved : undefined;
    undoToast(
      n > 0 ? `Usunięto „${c.name}” · ${expensesText(n)} w „${data.categories.find((x) => x.id === targetId)?.name}”` : `Usunięto kategorię „${c.name}”`,
      moved && (() => restoreCategory(c.id, moved, targetId)),
    );
    onClose();
  }

  const serverError = error && (
    <p role="alert" className={cn(FERR, "flex-none")}>
      {error}
    </p>
  );

  if (category && moving) {
    return (
      <SportDialog
        narrow
        title={`Usunąć „${category.name}”?`}
        description={`Ma ${expensesText(n)}. Wybierz, dokąd je przenieść.`}
        pending={pending}
        onClose={onClose}
        cancelLabel="Wróć"
        onCancel={() => {
          setError("");
          setMoving(false);
        }}
        actions={
          <Button variant="destructive" className="bg-[#b42318] px-4 hover:bg-[#912018]" disabled={pending} onClick={() => void remove(category)}>
            Przenieś i usuń
          </Button>
        }
      >
        <div className={cn(FLD, "flex-none")}>
          <span className={LABEL}>Przenieś do</span>
          <ToggleGroup type="single" aria-label="Przenieś do" value={targetId} onValueChange={(v) => v && setTargetId(v)} spacing={2} className="w-full flex-wrap">
            {data.categories
              .filter((c) => c.id !== category.id && isPickable(c))
              .map((c) => (
                <ToggleGroupItem key={c.id} value={c.id} className={cn(CHIP, "max-w-full gap-1.5 px-[13px] text-sm font-normal")}>
                  <i aria-hidden="true" className="size-2 flex-none rounded-[2px]" style={{ background: categoryColor(c.color) }} />
                  <span className="truncate">{c.name}</span>
                </ToggleGroupItem>
              ))}
          </ToggleGroup>
        </div>
        {serverError}
      </SportDialog>
    );
  }

  return (
    <SportDialog
      narrow
      title={category ? `Kategoria „${category.name}”` : "Nowa kategoria"}
      pending={pending}
      onClose={onClose}
      info={
        category &&
        system === null && (
          <Button
            variant="ghost"
            className="mr-auto px-4 text-[#b42318] hover:text-[#b42318]"
            disabled={pending}
            onClick={() => (n > 0 ? setMoving(true) : void remove(category))}
          >
            Usuń
          </Button>
        )
      }
      actions={
        <Button className="px-4" disabled={pending} onClick={() => void save()}>
          {category ? "Zapisz zmiany" : "Dodaj kategorię"}
        </Button>
      }
    >
      <div className={cn(FLD, "flex-none")}>
        <label htmlFor="category-name" className={LABEL}>Nazwa</label>
        <Input
          id="category-name"
          autoComplete="off"
          maxLength={40}
          placeholder="np. Zwierzęta"
          value={name}
          disabled={system !== null}
          aria-invalid={nameError}
          aria-describedby={nameError ? "category-name-error" : system !== null ? "category-name-hint" : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
          }}
          className={cn(INPUT, "font-sans disabled:bg-[#fafafa] disabled:text-muted-foreground disabled:opacity-100")}
        />
        {nameError && (
          <span id="category-name-error" role="alert" className={FERR}>
            {taken ? "Taka kategoria już jest." : "Podaj nazwę kategorii."}
          </span>
        )}
        {system !== null && (
          <span id="category-name-hint" className={HINT}>
            {SYSTEM_HINT[system]}
          </span>
        )}
      </div>

      <div className={cn(FLD, "flex-none")}>
        <span className={LABEL}>Kolor</span>
        <ToggleGroup type="single" aria-label="Kolor" value={color} onValueChange={(v) => v && setColor(v)} spacing={1.75} className="w-full flex-wrap px-0.5 py-1">
          {CATEGORY_COLORS.map(({ key, color: shown, name: label }) => {
            const busy = data.categories.some((c) => c.color === key && c.id !== category?.id);
            return (
              <ToggleGroupItem
                key={key}
                value={key}
                aria-label={`Kolor ${label}${busy ? " (już używany)" : ""}`}
                className={cn(
                  "size-7 min-w-0 rounded-[6px] p-0 transition-[box-shadow] focus-visible:opacity-100 data-[state=on]:opacity-100 data-[state=on]:shadow-[0_0_0_2px_#fff,0_0_0_4px_#18181b]",
                  busy && "opacity-[.32]",
                )}
                // The inline color beats the "on" background from ToggleGroup
                style={{ background: shown }}
              />
            );
          })}
        </ToggleGroup>
        <span className={HINT}>Wyblakłe są już zajęte, ale można je wybrać.</span>
      </div>
      {serverError}
    </SportDialog>
  );
}
