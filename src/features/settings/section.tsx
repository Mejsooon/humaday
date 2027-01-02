"use client";

// Shared parts of the settings: a section with a description on the left, a panel with 72 px rows, a footer and
// controls.
import * as React from "react";
import { ChevronsUpDown, Minus, Plus } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";

import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export const BTN_S = "border-black/10 bg-white px-4 has-[>svg]:px-4 hover:bg-[#f6f6f6] hover:text-[#18181b]";
export const BTN_DNG = cn(BTN_S, "border-[#f3d4d2] text-[#b42318] hover:bg-[#fef2f2] hover:text-[#b42318]");
const LINE = "border-black/[.07]";

export function Section({
  title,
  description,
  nr,
  name = title,
  meta,
  testId,
  children,
}: {
  title: string;
  description: React.ReactNode;
  // The number in the label ":: 02 · NAZWA"; without it the panel has no header
  nr?: string;
  name?: string;
  // On the right in the panel header
  meta?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}) {
  const id = React.useId();
  return (
    <section
      aria-labelledby={id}
      data-testid={testId}
      className={cn("grid grid-cols-[260px_minmax(0,1fr)] gap-x-10 border-t py-8 first:border-t-0 first:pt-2 max-[1439px]:grid-cols-[220px_minmax(0,1fr)] max-[1439px]:gap-x-8", LINE)}
    >
      <div>
        <h2 id={id} className="m-0 mb-2 font-[family-name:var(--font-heading)] text-base leading-[22px] font-medium tracking-[-.01em]">
          {title}
        </h2>
        <p className="m-0 text-[13.5px] leading-5 text-[#52525b]">{description}</p>
      </div>
      <div className={cn("min-w-0 rounded-[12px] border bg-white shadow-xs", LINE, !nr && "[&>:first-child]:border-t-0")}>
        {nr && (
          <div className="flex min-h-[60px] items-center justify-between gap-3 px-7 py-[9px]">
            <span className="kk-13">
              :: {nr} · <b>{name}</b>
            </span>
            {typeof meta === "string" ? <span className="kk-12">{meta}</span> : meta}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

// Label and description on the left, the control on the right
export function Row({
  title,
  description,
  icon,
  warn = false,
  muted = false,
  label,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  // An amber description (limit used up)
  warn?: boolean;
  muted?: boolean;
  // The row name as a group, when it has several controls
  label?: string;
  children?: React.ReactNode;
}) {
  return (
    <div role={label ? "group" : undefined} aria-label={label} className={cn("flex min-h-[72px] items-center gap-5 border-t px-7 py-3.5", LINE)}>
      {icon}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className={cn("truncate text-sm leading-5 font-medium max-[1439px]:break-words max-[1439px]:whitespace-normal", muted && "text-muted-foreground")}>{title}</div>
        {description && <div className={cn("text-[12.5px] leading-[18px] break-words text-muted-foreground", warn && "text-[#b45309]")}>{description}</div>}
      </div>
      {children && <div className="flex flex-none items-center gap-2.5">{children}</div>}
    </div>
  );
}

// A square with initials or an icon
export function RowIcon({ color = "#3f3f46", background = "#f4f4f5", children }: { color?: string; background?: string; children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      style={{ color, background }}
      className="grid size-9 flex-none place-items-center rounded-[6px] font-mono text-xs font-medium tracking-[.02em] [&_svg]:size-4"
    >
      {children}
    </span>
  );
}

// Mono text on the left, an action on the right
export function Foot({ text, tone, danger = false, children }: { text: React.ReactNode; tone?: "ok" | "bad"; danger?: boolean; children?: React.ReactNode }) {
  return (
    <div className={cn("flex min-h-[68px] items-center justify-between gap-4 rounded-b-[12px] border-t bg-[#fafafa] px-7 py-3.5", LINE, danger && "bg-[#fef6f6]")}>
      <span
        role="status"
        className={cn(
          "font-mono text-xs leading-4 tracking-[.05em] text-muted-foreground",
          tone === "ok" && "text-[#2f5239]",
          tone === "bad" && "text-[#b42318]",
        )}
      >
        {text}
      </span>
      {children}
    </div>
  );
}

// A save error under the card's rows
export function RowError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className={cn("m-0 border-t px-7 py-3.5 text-[13px] leading-[18px] text-[#b42318]", LINE)}>
      {children}
    </p>
  );
}

export function Pill({ tone, dot = false, children }: { tone: "ok" | "warn" | "gray"; dot?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 flex-none items-center gap-1.5 rounded-[6px] px-[9px] text-xs font-medium whitespace-nowrap",
        tone === "ok" ? "bg-[#ecf5ee] text-[#2f5239]" : tone === "warn" ? "bg-[#fdf4d7] text-[#7a5a06]" : "bg-[#f4f4f5] text-[#52525b]",
      )}
    >
      {dot && <i aria-hidden="true" className="size-1.5 rounded-[2px] bg-current" />}
      {children}
    </span>
  );
}

export function Seg<T extends string>({
  label,
  value,
  options,
  mono = false,
  disabled = false,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  mono?: boolean;
  disabled?: boolean;
  onChange?: (v: T) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label={label}
      value={value}
      disabled={disabled}
      // An empty value = a click on the selected one; something must always be selected
      onValueChange={(v) => v && onChange?.(v as T)}
      className="overflow-hidden rounded-[6px] border border-black/10 bg-white shadow-xs"
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          className={cn(
            "h-[38px] border-l border-black/10 px-3.5 text-sm font-medium text-[#52525b] first:border-l-0 hover:bg-black/[.04] hover:text-[#18181b] focus-visible:ring-inset data-[state=on]:bg-black/[.06] data-[state=on]:text-[#18181b]",
            mono && "font-mono text-[12.5px]",
          )}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function Step({
  label,
  value,
  narrow = false,
  decDisabled = false,
  incDisabled = false,
  onDec,
  onInc,
}: {
  label: string;
  value: string;
  narrow?: boolean;
  decDisabled?: boolean;
  incDisabled?: boolean;
  onDec: () => void;
  onInc: () => void;
}) {
  const buttonClass =
    "grid h-full w-10 cursor-pointer place-items-center border-0 bg-white p-0 text-[#3f3f46] outline-none hover:bg-black/[.04] focus-visible:shadow-focus-inset disabled:cursor-default disabled:opacity-40 disabled:hover:bg-white";
  return (
    <span role="group" aria-label={label} className="inline-flex h-10 w-fit items-center overflow-hidden rounded-[6px] border border-black/10 bg-white shadow-xs">
      <button type="button" aria-label={`${label}: mniej`} disabled={decDisabled} onClick={onDec} className={cn(buttonClass, narrow && "max-[1439px]:w-8")}>
        <Minus aria-hidden="true" className="size-3.5" />
      </button>
      <b
        aria-live="polite"
        className={cn(
          "border-x border-black/10 px-2 text-center font-mono text-[12.5px] leading-[38px] font-medium whitespace-nowrap tabular-nums",
          narrow ? "min-w-[62px] max-[1439px]:min-w-[58px]" : "min-w-[104px] max-[1439px]:min-w-[88px]",
        )}
      >
        {value}
      </b>
      <button type="button" aria-label={`${label}: więcej`} disabled={incDisabled} onClick={onInc} className={cn(buttonClass, narrow && "max-[1439px]:w-8")}>
        <Plus aria-hidden="true" className="size-3.5" />
      </button>
    </span>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  width = 170,
  mono = false,
  disabled = false,
  className,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint?: string }[];
  width?: number | string;
  mono?: boolean;
  disabled?: boolean;
  className?: string;
  onChange?: (v: T) => void;
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={(v) => onChange?.(v as T)}>
      <SelectPrimitive.Trigger
        aria-label={label}
        style={{ width }}
        className={cn(
          "flex h-10 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-black/10 bg-white px-3 text-[13.5px] text-[#18181b] shadow-xs outline-none focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-[#a1a1aa]",
          mono && "font-mono text-[12.5px] tabular-nums",
          className,
        )}
      >
        <span className="truncate">
          <SelectValue>{options.find((o) => o.value === value)?.label}</SelectValue>
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-3.5 flex-none text-muted-foreground" />
      </SelectPrimitive.Trigger>
      <SelectContent position="popper" align="end" className="max-h-[300px] rounded-[8px] border-black/[.07] [&>[data-radix-select-viewport]]:p-2">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className={cn("rounded-[6px] text-[13.5px]", mono && "font-mono text-[12.5px] tabular-nums")}>
            <span className="flex flex-col">
              {o.label}
              {o.hint && <span className="font-mono text-xs text-muted-foreground">{o.hint}</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// A square 40 × 22 switch
export function Toggle({ label, checked, disabled = false, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      className="rounded-[6px] border-2 shadow-none data-[state=checked]:bg-[#3f7350] data-[state=unchecked]:bg-[#d4d4d8] [&>[data-slot=switch-thumb]]:rounded-[4px] [&>[data-slot=switch-thumb]]:shadow-xs [&>[data-slot=switch-thumb]]:data-[state=checked]:translate-x-[18px]"
    />
  );
}

// How much of a monthly limit is gone
export function Used({ used, text = String(used), max, what, warn = false }: { used: number; text?: string; max: number; what: string; warn?: boolean }) {
  return (
    <div className="flex flex-col gap-3.5 px-7 pb-6">
      <p className="m-0">
        <b className="font-mono text-[30px] leading-[34px] font-semibold tracking-[-.03em] tabular-nums">{text}</b>
        <small className="ml-1.5 text-[13px] text-muted-foreground">{`/ ${max} ${what} w tym miesiącu`}</small>
      </p>
      <span aria-hidden="true" className="block h-1.5 rounded-[2px] bg-brand/15">
        <i className={cn("block h-full rounded-[2px]", warn ? "bg-[#b45309]" : "bg-brand")} style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
      </span>
    </div>
  );
}

// Times "HH:MM" every `step` minutes; `extra` is a saved time outside the grid
export function hourOptions(fromMin: number, toMin: number, step: number, extra?: string) {
  const list = Array.from({ length: Math.floor((toMin - fromMin) / step) + 1 }, (_, i) => {
    const m = (fromMin + i * step) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  });
  const full = extra && !list.includes(extra) ? [extra, ...list] : list;
  return full.map((t) => ({ value: t, label: t }));
}
