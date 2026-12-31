"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { parseAmount } from "@/features/money/model";
import { FERR, SportDialog } from "@/features/sport/sport-dialog";
import { bookingMoney, tripMoney, type TripBooking, type TripPage } from "./model";
import { Field } from "./trip-ui";
import type { useTripSave } from "./use-trip-save";

export function RefundDialog({ page, save, booking, onClose }: { page: TripPage; save: ReturnType<typeof useTripSave>; booking: TripBooking; onClose: () => void }) {
  const { trip, payments } = page.data;
  const money = (cents: number) => tripMoney(cents, page.currency);
  // The state as of opening: during the save the refund is already subtracted
  const [m] = useState(() => bookingMoney(booking, trip.people, payments));
  // A retried save after a lost response updates the same refund
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(tripMoney(m.over || m.net, "").replace(/\s/g, ""));
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const cents = parseAmount(amount) ?? 0;
  const invalid = cents <= 0 || cents > m.net;

  async function submit() {
    if (pending) return;
    setTried(true);
    if (invalid) return document.getElementById("rf-v")?.focus();
    setPending(true);
    if (await save.refundBooking(booking.id, { id, amount: cents }, `Zwrot ${money(cents)} · koszt wyjazdu niższy`)) onClose();
    else setPending(false);
  }

  return (
    <SportDialog
      title="Zapisz zwrot"
      description={booking.title}
      className="w-[min(520px,calc(100vw-32px))]"
      pending={pending}
      onClose={onClose}
      actions={
        <Button className="px-4" disabled={pending} onClick={() => void submit()}>
          Zapisz zwrot
        </Button>
      }
    >
      <div className="flex flex-none flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <Field
            id="rf-v"
            label="Kwota zwrotu"
            unit={page.currency}
            inputMode="decimal"
            value={amount}
            aria-invalid={tried && invalid}
            aria-describedby={tried && invalid ? "rf-e" : undefined}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void submit()}
          />
          {tried && invalid && (
            <span id="rf-e" role="alert" className={FERR}>
              {`Zwrot od 0,01 do ${money(m.net)}.`}
            </span>
          )}
        </div>
        <span className="text-xs leading-4 text-[#52525b]">
          Obniży koszt wyjazdu, więc w budżecie zostanie więcej.
        </span>
      </div>
    </SportDialog>
  );
}
