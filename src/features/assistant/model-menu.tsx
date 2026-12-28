"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { offsetAbove, PANEL, TOOL } from "./chat-composer";
import { chooseModel, useChosenModel } from "./chosen-model";
import { MODELS, type ModelKey } from "./models";

export function ModelMenu({ models, disabled, focusField }: { models: ModelKey[]; disabled: boolean; focusField: () => void }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  // Next keeps the left screen in <Activity>
  useLayoutEffect(() => () => setIsOpen(false), []);
  const chosen = useChosenModel(models);
  if (models.length < 2) return null;

  return (
    <DropdownMenu
      modal={false}
      open={isOpen}
      onOpenChange={(open) => {
        if (open) setOffset(offsetAbove(triggerRef.current));
        setIsOpen(open);
      }}
    >
      <DropdownMenuTrigger ref={triggerRef} type="button" aria-label={`Model: ${MODELS[chosen].name}`} disabled={disabled} className={cn(TOOL, "whitespace-nowrap")}>
        {MODELS[chosen].name}
        <ChevronDown size={13} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={offset}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusField();
        }}
        className={cn(PANEL, "w-[240px]")}
      >
        <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">Kto odpowiada</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={chosen} onValueChange={(key) => chooseModel(key as ModelKey)}>
          {models.map((key) => (
            <DropdownMenuRadioItem key={key} value={key} className="min-h-9 gap-2.5 rounded-md px-2 py-1 [&>span:first-child]:hidden">
              <span className="flex flex-1 flex-col text-[13.5px] leading-5">
                {MODELS[key].name}
                <small className="text-xs leading-4 text-muted-foreground">{MODELS[key].description}</small>
              </span>
              <Check size={15} aria-hidden="true" className={cn("text-brand", key !== chosen && "invisible")} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
