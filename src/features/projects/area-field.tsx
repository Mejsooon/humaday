"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DIALOG_CHIP } from "@/features/learn/genres-dialog";
import { FERR, FLD, INPUT, LBL } from "@/features/sport/sport-dialog";
import { cn } from "@/lib/utils";
import type { Area } from "./model";
import { saveNewArea } from "./project-saves";
import { areaInputSchema, AREA_TAKEN } from "./schemas";

// The field label of the project dialogs (12 px in the simplified layout)
export const LABEL = cn(LBL, "leading-5");

export const NEW_AREA_ID = "pj-new-area";

// A name that was typed but not added would be lost when the project is saved; true = its field got the focus
export function focusUnsavedArea() {
  const field = document.getElementById("ar-n");
  if (!(field instanceof HTMLInputElement) || field.value.trim() === "") return false;
  field.focus();
  return true;
}

export function AreaForm({ areas, area, onSave, onCancel }: { areas: Area[]; area: Area | null; onSave: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(area?.name ?? "");
  const [tried, setTried] = useState(false);

  const typed = name.trim();
  const taken = areas.some((a) => a.id !== area?.id && a.name.toLowerCase() === typed.toLowerCase());
  const nameError = areaInputSchema.shape.name.safeParse(name).error?.issues[0].message ?? (taken ? AREA_TAKEN : "");
  const error = tried ? nameError : "";

  function save() {
    setTried(true);
    if (nameError) return document.getElementById("ar-n")?.focus();
    onSave(typed);
  }

  return (
    <div className="flex flex-none flex-col gap-3.5 rounded-[8px] border border-black/[.07] bg-[#fafaf8] p-4">
      <div className={FLD}>
        <label htmlFor="ar-n" className={LABEL}>
          {area ? "Nazwa obszaru" : "Nowy obszar"}
        </label>
        <Input
          id="ar-n"
          autoFocus
          autoComplete="off"
          maxLength={30}
          placeholder="np. Wolontariat"
          value={name}
          aria-invalid={error !== ""}
          aria-describedby={error ? "ar-error" : undefined}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // In the project dialog Enter would save the whole project
            e.stopPropagation();
            // The form closes at once, and Enter would click the button that takes its focus
            e.preventDefault();
            save();
          }}
          className={cn(INPUT, "bg-white font-sans")}
        />
        {error && (
          <span id="ar-error" role="alert" className={FERR}>
            {error}
          </span>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" className="border-black/10 bg-white px-3.5" onClick={onCancel}>
          Anuluj
        </Button>
        <Button size="sm" className="px-3.5" onClick={save}>
          {area ? "Zapisz" : "Dodaj"}
        </Button>
      </div>
    </div>
  );
}

export function AreaField({
  areas,
  value,
  onChange,
  adding,
  onAdding,
}: {
  areas: Area[];
  value: string;
  onChange: (id: string) => void;
  // The dialog holds this state, because Escape closes the form first
  adding: boolean;
  onAdding: (v: boolean) => void;
}) {
  return (
    <div className={FLD}>
      <span className={LABEL}>Obszar</span>
      <div className="flex flex-wrap gap-2">
        {/* contents: "+ Nowy" wraps together with the areas */}
        <ToggleGroup type="single" aria-label="Obszar projektu" value={value} onValueChange={(v) => v && onChange(v)} spacing={2} className="contents">
          {areas.map((a) => (
            <ToggleGroupItem key={a.id} value={a.id} className={cn(DIALOG_CHIP, "max-w-full")}>
              <span className="truncate">{a.name}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          id={NEW_AREA_ID}
          type="button"
          variant="outline"
          aria-expanded={adding}
          className={cn(DIALOG_CHIP, "border-dashed text-[#52525b] shadow-none")}
          onClick={() => onAdding(true)}
        >
          + Nowy
        </Button>
      </div>
      {adding && (
        <AreaForm
          areas={areas}
          area={null}
          onSave={(name) => {
            onChange(saveNewArea(name));
            onAdding(false);
          }}
          onCancel={() => onAdding(false)}
        />
      )}
    </div>
  );
}
