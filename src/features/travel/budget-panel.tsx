"use client";

import { Fragment, useState, type Dispatch, type SetStateAction } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { parseAmount } from "@/features/money/model";
import { FERR } from "@/features/sport/sport-dialog";
import { cn } from "@/lib/utils";
import { dm, expenseMoney, otherExpenses, paymentText, tripBudget, tripMoney } from "./model";
import { BAD_EXPENSE, BAD_PAID, type ExpensePayInput } from "./schemas";
import type { TripSideProps } from "./trip-side";
import { PANEL_FIELD, PANEL_FOOT, Segment } from "./trip-ui";
import { useRowFocus } from "./use-row-focus";

export const EMPTY_EXPENSE = { name: "", amount: "", kind: "paid" as "paid" | "planned" };

const REMOVE =
  "grid size-9 cursor-pointer place-items-center rounded-[4px] border-0 bg-transparent p-0 text-muted-foreground outline-none hover:bg-black/[.04] hover:text-[#b42318] focus-visible:shadow-focus";

// The typed expense lives above the block, which unmounts when it closes
type Props = Pick<TripSideProps, "page" | "save"> & { fields: typeof EMPTY_EXPENSE; setFields: Dispatch<SetStateAction<typeof EMPTY_EXPENSE>> };

export function BudgetPanel({ page, save, fields, setFields }: Props) {
  const { trip, bookings, payments, expenses: planned } = page.data;
  const money = (cents: number) => tripMoney(cents, page.currency);
  const b = tripBudget(page.data);
  const parts = [
    { t: "Wydane", v: b.paid, c: "#3f7350" },
    { t: "Zaplanowane, jeszcze niezapłacone", v: b.planned, c: "repeating-linear-gradient(-45deg,#3f7350 0 2px,#d7e5db 2px 5px)" },
  ];
  const purposes = [
    { t: "Rezerwacje", v: b.bookings, due: b.due },
    { t: "Plan dni", v: b.plan, due: b.duePlan },
    { t: "Inne wydatki", v: b.other, due: b.dueOther },
  ];
  // Refunds left among other expenses can make a negative value, which the bar does not draw
  const scale = Math.max(trip.budget, parts.reduce((a, p) => a + Math.max(0, p.v), 0));
  const deposits = bookings.filter((x) => x.securityDeposit > 0);
  const expenses = otherExpenses(payments).filter((p) => !p.expenseId).sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt));

  const focusAfterDelete = useRowFocus();
  const [tried, setTried] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const name = fields.name.trim();
  const amount = parseAmount(fields.amount) ?? 0;
  const invalid = tried && (!name || amount <= 0);

  function add() {
    if (!name || amount <= 0) {
      setTried(true);
      return document.getElementById(name ? "bd-v" : "bd-n")?.focus();
    }
    setTried(false);
    setFields({ ...EMPTY_EXPENSE, kind: fields.kind });
    document.getElementById("bd-n")?.focus();
    const id = crypto.randomUUID();
    if (fields.kind === "planned") save.addPlanned({ id, name, amount });
    else save.addExpense({ id, description: name, amount });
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
        {deposits.length > 0 && <span className="kk-12 mt-2.5">Kaucje · zwrotne, poza budżetem</span>}
        {deposits.map((x) => (
          <div key={x.id} className="grid h-[30px] flex-none grid-cols-[minmax(0,1fr)_auto_84px] items-center gap-2.5 text-[13.5px]">
            <span className="truncate" title={x.title}>
              {x.title}
            </span>
            <small className="text-xs text-muted-foreground">blokada na karcie</small>
            <span className="text-right font-mono text-[13px]">{money(x.securityDeposit)}</span>
          </div>
        ))}
        <span className="kk-12 mt-2.5">Inne wydatki</span>
        {planned.map((e) => {
          const { paid, left } = expenseMoney(e, payments);
          return (
            <Fragment key={e.id}>
              <div className="grid h-14 flex-none grid-cols-[minmax(0,1fr)_auto_auto_36px] items-center gap-2.5 border-t border-black/[.07] text-[13.5px]">
                <span className="min-w-0 truncate" title={e.name}>
                  {e.name}
                  <small className="block text-xs text-muted-foreground">{paid ? `zapłacone ${money(paid)}` : "zaplanowane"}</small>
                </span>
                <span className="font-mono text-[13px]">{money(paid + left)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Zapłacone: ${e.name}`}
                  aria-expanded={payingId === e.id}
                  onClick={() => setPayingId(payingId === e.id ? null : e.id)}
                  className="border-black/10 bg-white px-3 hover:bg-[#f4f4f5]"
                >
                  Zapłacone
                </Button>
                <button
                  type="button"
                  data-remove="expense"
                  aria-label={`Usuń wydatek: ${e.name}`}
                  title={paid ? "Usuń plan, zapłaty zostaną" : "Usuń"}
                  onClick={(ev) => {
                    focusAfterDelete(ev.currentTarget, "#tp-budget [data-remove]", "bd-n");
                    save.deletePlanned(e.id);
                  }}
                  className={REMOVE}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>
              {payingId === e.id && (
                <PayPlanned
                  name={e.name}
                  left={left}
                  currency={page.currency}
                  onPay={(pay) => {
                    setPayingId(null);
                    document.getElementById("bd-n")?.focus();
                    save.payPlanned(e, pay);
                  }}
                />
              )}
            </Fragment>
          );
        })}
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
                  save.deleteExpense(e.id);
                }}
                className={REMOVE}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          );
        })}
        <div className="mt-1.5 flex-none *:w-full">
          <Segment label="Nowy wydatek" value={fields.kind} options={[["paid", "Zapłacony"], ["planned", "Zaplanowany"]]} onChange={(kind) => setFields({ ...fields, kind })} className="flex-1" />
        </div>
        <form
          noValidate
          className="grid grid-cols-[minmax(0,1fr)_84px_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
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

function PayPlanned({ name, left, currency, onPay }: { name: string; left: number; currency: string; onPay: (pay: ExpensePayInput) => void }) {
  const [text, setText] = useState(left ? tripMoney(left, "").replace(/\s/g, "") : "");
  const [isAll, setIsAll] = useState(true);
  const [tried, setTried] = useState(false);
  const amount = parseAmount(text) ?? 0;
  const invalid = tried && amount <= 0;
  return (
    <form
      noValidate
      aria-label={`Zapłacone: ${name}`}
      className="flex flex-none flex-col gap-2.5 rounded-[8px] border border-black/[.07] bg-[#fafafa] p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount <= 0) {
          setTried(true);
          return document.getElementById("bd-pay")?.focus();
        }
        onPay({ id: crypto.randomUUID(), amount, isAll });
      }}
    >
      <div className="flex items-center gap-2">
        <span className="relative block w-28">
          <Input
            id="bd-pay"
            autoFocus
            autoComplete="off"
            inputMode="decimal"
            placeholder="0"
            aria-label="Zapłacona kwota"
            aria-invalid={invalid}
            aria-describedby="bd-pay-h"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={cn(PANEL_FIELD, "bg-white pr-7")}
          />
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">
            {currency}
          </span>
        </span>
        <label className="flex cursor-pointer items-center gap-2 text-[13.5px]">
          <Checkbox checked={isAll} onCheckedChange={(on) => setIsAll(on === true)} />
          To już całość
        </label>
        <Button type="submit" size="sm" className="ml-auto px-3.5 shadow-none">
          Zapisz
        </Button>
      </div>
      <span id="bd-pay-h" role={invalid ? "alert" : undefined} className={invalid ? FERR : "text-xs leading-4 text-[#52525b]"}>
        {invalid ? BAD_PAID : isAll ? "Prawdziwa kwota zastąpi zaplanowaną." : `Kolejna część, np. jedno tankowanie. Zaplanowane zostanie ${tripMoney(Math.max(0, left - Math.max(0, amount)), currency)}.`}
      </span>
    </form>
  );
}
