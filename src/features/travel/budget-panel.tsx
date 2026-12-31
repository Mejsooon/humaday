"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseAmount } from "@/features/money/model";
import { FERR } from "@/features/sport/sport-dialog";
import { cn } from "@/lib/utils";
import { dm, otherExpenses, paymentText, tripBudget, tripMoney } from "./model";
import { BAD_EXPENSE } from "./schemas";
import type { TripSideProps } from "./trip-side";
import { PANEL_FIELD, PANEL_FOOT } from "./trip-ui";
import { useRowFocus } from "./use-row-focus";

export const EMPTY_EXPENSE = { id: "", name: "", amount: "" };

// The typed expense lives above the block, which unmounts when it closes, also before the server answers
type Props = Pick<TripSideProps, "page" | "save"> & { fields: typeof EMPTY_EXPENSE; setFields: Dispatch<SetStateAction<typeof EMPTY_EXPENSE>> };

export function BudgetPanel({ page, save, fields, setFields }: Props) {
  const { trip, payments } = page.data;
  const money = (cents: number) => tripMoney(cents, page.currency);
  const b = tripBudget(page.data);
  const parts = [
    { t: "Wydane", v: b.paid, c: "#3f7350" },
    { t: "Zaplanowane, jeszcze niezapłacone", v: b.planned, c: "repeating-linear-gradient(-45deg,#3f7350 0 2px,#d7e5db 2px 5px)" },
  ];
  const purposes = [
    { t: "Rezerwacje", v: b.bookings, due: b.due },
    { t: "Plan dni", v: b.plan, due: b.duePlan },
    { t: "Inne wydatki", v: b.other, due: 0 },
  ];
  // Refunds left among other expenses can make a negative value, which the bar does not draw
  const scale = Math.max(trip.budget, parts.reduce((a, p) => a + Math.max(0, p.v), 0));
  const expenses = otherExpenses(payments).sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt));

  const focusAfterDelete = useRowFocus();
  const [tried, setTried] = useState(false);
  const name = fields.name.trim();
  const amount = parseAmount(fields.amount) ?? 0;
  const invalid = tried && (!name || amount <= 0);

  async function add() {
    if (!name || amount <= 0) {
      setTried(true);
      return document.getElementById(name ? "bd-v" : "bd-n")?.focus();
    }
    // A failed entry returns to the fields with its id: a retry after a lost response does not add it twice
    const entry = { ...fields, id: fields.id || crypto.randomUUID() };
    setTried(false);
    setFields(EMPTY_EXPENSE);
    document.getElementById("bd-n")?.focus();
    const ok = await save.addExpense({ id: entry.id, description: name, amount }, `Dodano wydatek ${money(amount)}`);
    // Unless the fields already hold the next one
    if (!ok) setFields((p) => (p.name || p.amount ? p : entry));
  }

  return (
    <>
      <div id="tp-budget" className="flex max-h-[min(600px,calc(var(--radix-popover-content-available-height)-111px))] flex-col gap-3 overflow-y-auto px-6 pt-[22px] pb-6">
        <span
          role="img"
          aria-label={`Wydane ${money(b.paid)}, zaplanowane ${money(b.planned)} z budżetu ${money(trip.budget)}`}
          className="mb-1.5 flex h-2 flex-none overflow-hidden rounded-full bg-black/[.06]"
        >
          {parts.map((p) => (
            <i
              key={p.t}
              className="h-full transition-[width] duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
              style={{ width: `${(Math.max(0, p.v) / scale) * 100}%`, background: p.c }}
            />
          ))}
        </span>
        {parts.map((p) => (
          <div key={p.t} className="grid h-[26px] flex-none grid-cols-[8px_minmax(0,1fr)_auto] items-center gap-2.5 text-[13.5px]">
            <i aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: p.c }} />
            <span className="truncate text-[#3f3f46]">{p.t}</span>
            <span className="font-mono text-[13px]">{money(p.v)}</span>
          </div>
        ))}
        <div className="mt-0.5 flex h-11 flex-none items-center justify-between border-t border-black/[.07] text-[13.5px]">
          <span>{b.left >= 0 ? "Wolne, do zaplanowania" : "Ponad budżet"}</span>
          <b className={cn("font-mono text-[13px] font-medium", b.left < 0 ? "text-[#b42318]" : "text-[#2f5239]")}>{money(Math.abs(b.left))}</b>
        </div>
        <span className="kk-12 mt-2.5">Na co idzie</span>
        {purposes.map((p) => (
          <div key={p.t} className="grid h-[30px] flex-none grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-2.5 text-[13.5px]">
            <span>{p.t}</span>
            <small className="text-xs text-muted-foreground">{p.due ? `niezapłacone ${money(p.due)}` : p.v ? "zapłacone" : ""}</small>
            <span className="text-right font-mono text-[13px]">{money(p.v)}</span>
          </div>
        ))}
        <span className="kk-12 mt-2.5">Inne wydatki</span>
        {expenses.map((e) => {
          const description = paymentText(e);
          return (
            <div key={e.id} className="grid h-11 flex-none grid-cols-[minmax(0,1fr)_auto_36px] items-center gap-2.5 border-t border-black/[.07] text-[13.5px]">
              <span className="truncate" title={`${description} · ${dm(e.date)}`}>
                {description} <small className="text-xs text-muted-foreground">{dm(e.date)}</small>
              </span>
              <span className="font-mono text-[13px]">{money(e.amount)}</span>
              <button
                type="button"
                data-remove="expense"
                aria-label={`Usuń wydatek: ${description}`}
                title="Usuń"
                onClick={(ev) => {
                  focusAfterDelete(ev.currentTarget, "#tp-budget [data-remove]", "bd-n");
                  void save.deleteExpense(e.id, `Usunięto wydatek „${description}”`);
                }}
                className="grid size-9 cursor-pointer place-items-center rounded-[4px] border-0 bg-transparent p-0 text-muted-foreground outline-none hover:bg-black/[.04] hover:text-[#b42318] focus-visible:shadow-focus"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          );
        })}
        <form
          noValidate
          className="mt-1.5 grid grid-cols-[minmax(0,1fr)_84px_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            id="bd-n"
            autoComplete="off"
            maxLength={200}
            placeholder="Nazwa"
            aria-label="Nowy wydatek: nazwa"
            aria-invalid={invalid && !name}
            aria-describedby={invalid ? "bd-e" : undefined}
            value={fields.name}
            onChange={(e) => setFields({ ...fields, name: e.target.value })}
            className={PANEL_FIELD}
          />
          <span className="relative block">
            <Input
              id="bd-v"
              autoComplete="off"
              inputMode="decimal"
              placeholder="0"
              aria-label="Nowy wydatek: kwota"
              aria-invalid={invalid && amount <= 0}
              aria-describedby={invalid ? "bd-e" : undefined}
              value={fields.amount}
              onChange={(e) => setFields({ ...fields, amount: e.target.value })}
              className={cn(PANEL_FIELD, "pr-7")}
            />
            <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">
              {page.currency}
            </span>
          </span>
          <Button type="submit" variant="outline" size="sm" className="border-black/10 bg-white px-3.5 hover:bg-[#f4f4f5]">
            Dodaj
          </Button>
        </form>
        {invalid && (
          <span id="bd-e" role="alert" className={FERR}>
            {BAD_EXPENSE}
          </span>
        )}
      </div>
      <div className={PANEL_FOOT}>
        {b.paid > trip.budget ? "Wydane ponad budżet" : "Możesz jeszcze wydać"}
        <b>{money(Math.abs(trip.budget - b.paid))}</b>
      </div>
    </>
  );
}
