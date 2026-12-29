"use client";

// "Zapłacone" of a plan point: the button in the row with its popover, and the check shared with the dialog
import { useState } from "react";
import { Check } from "lucide-react";

import { formatDatePl, type IsoDate } from "@/components/controls/calendar-math";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { parseAmount } from "@/features/money/model";
import { FERR } from "@/features/sport/sport-dialog";
import { dm, parseDay, pointPaid, tripMoney, type TripPage, type TripPoint } from "./model";
import { BAD_PAID, BAD_PAID_DAY, type PointPayInput } from "./schemas";
import { Field } from "./trip-ui";
import type { useTripSave } from "./use-trip-save";

export type PayFields = { amount: string; date: string };
export type PayCheck = { ok: true; amount: number; date: IsoDate } | { ok: false; field: keyof PayFields; message: string };
export function checkPay(f: PayFields, today: IsoDate): PayCheck {
  const amount = parseAmount(f.amount);
  const date = parseDay(f.date);
  if (amount === null || amount <= 0) return { ok: false, field: "amount", message: BAD_PAID };
  if (!date || date > today) return { ok: false, field: "date", message: BAD_PAID_DAY };
  return { ok: true, amount, date };
}
// Prefilled with what was paid, otherwise with the estimate and today
export function payFields(point: TripPoint, payments: TripPage["data"]["payments"], today: IsoDate): PayFields {
  const paid = pointPaid(point.id, payments);
  const amount = paid?.amount ?? point.cost;
  return { amount: amount ? tripMoney(amount, "").replace(/\s/g, "") : "", date: formatDatePl(paid?.date ?? today) };
}

export function PointPayment({ page, save, point }: { page: TripPage; save: ReturnType<typeof useTripSave>; point: TripPoint }) {
  const [open, setOpen] = useState(false);
  const paid = pointPaid(point.id, page.data.payments);
  const label = paid ? `Zapłacone ${dm(paid.date)}: ${point.title}` : `Oznacz jako zapłacone: ${point.title}`;
  return (
    // The popover is a child of the row in React, so its clicks would select the point
    <span onClick={(e) => e.stopPropagation()}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          role="checkbox"
          aria-checked={paid !== null}
          aria-label={label}
          title={label}
          className="group/pay inline-flex h-7 cursor-pointer items-center gap-2 rounded-[4px] border-0 bg-transparent p-0 text-[13px] whitespace-nowrap text-[#52525b] outline-none focus-visible:shadow-focus aria-checked:text-[#2f5239]"
        >
          <span className="grid size-4 flex-none place-items-center rounded-[4px] border-[1.5px] border-[#8a8a86] bg-white text-transparent group-hover/pay:border-[#3f7350] group-aria-checked/pay:border-[#3f7350] group-aria-checked/pay:bg-[#3f7350] group-aria-checked/pay:text-white">
            <Check aria-hidden="true" strokeWidth={3.5} className="size-2.5" />
          </span>
          Zapłacone
        </PopoverTrigger>
        <PopoverContent align="end" aria-label={label} className="w-[300px] p-3.5">
          <PayForm page={page} save={save} point={point} onClose={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </span>
  );
}

function PayForm({ page, save, point, onClose }: { page: TripPage; save: ReturnType<typeof useTripSave>; point: TripPoint; onClose: () => void }) {
  const money = (cents: number) => tripMoney(cents, page.currency);
  const [fields, setFields] = useState(() => payFields(point, page.data.payments, page.today));
  // A retry after a lost response updates the same payment
  const [id] = useState(() => crypto.randomUUID());
  const [tried, setTried] = useState(false);
  const isPaid = pointPaid(point.id, page.data.payments) !== null;
  const checked = checkPay(fields, page.today);
  const error = tried && !checked.ok ? checked : null;
  const fieldProps = (k: keyof PayFields) => ({
    id: `pp-${k}`,
    value: fields[k],
    onChange: (e: { target: { value: string } }) => setFields({ ...fields, [k]: e.target.value }),
    "aria-invalid": error?.field === k,
    "aria-describedby": error?.field === k ? "pp-error" : undefined,
  });

  function submit() {
    if (!checked.ok) {
      setTried(true);
      return document.getElementById(`pp-${checked.field}`)?.focus();
    }
    const { amount, date } = checked;
    const pay: PointPayInput = { id, amount, date };
    onClose();
    void save.payPoint(point, pay, `Zapłacone: ${point.title}, ${money(amount)}`);
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid grid-cols-2 gap-2.5">
        <Field {...fieldProps("amount")} label="Ile zapłacono" unit={page.currency} inputMode="decimal" placeholder="0" />
        <Field {...fieldProps("date")} label="Kiedy" placeholder="dd.mm.rrrr" />
      </div>
      {error && (
        <span id="pp-error" role="alert" className={FERR}>
          {error.message}
        </span>
      )}
      <span className="text-xs leading-4 text-[#52525b]">{point.cost ? `W planie było ${money(point.cost)}. Zapłacona kwota zastąpi szacunek.` : "Ta kwota trafi do wydanych."}</span>
      <div className="mt-1 flex justify-end gap-2">
        {isPaid && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mr-auto px-2.5 text-[13px]"
            onClick={() => {
              onClose();
              void save.payPoint(point, null, `Cofnięto zapłatę: ${point.title}`);
            }}
          >
            Cofnij zapłatę
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" className="border-black/10 bg-white px-2.5 text-[13px]" onClick={onClose}>
          Anuluj
        </Button>
        <Button type="submit" size="sm" className="px-2.5 text-[13px] shadow-none">
          Zapisz
        </Button>
      </div>
    </form>
  );
}
