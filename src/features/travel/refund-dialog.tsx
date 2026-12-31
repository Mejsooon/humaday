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
  // The state as of opening: an earlier save that ends now must not move the limit
  const [m] = useState(() => bookingMoney(booking, trip.people, payments));
  // A second click is the same refund
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(tripMoney(m.over || m.net, "").replace(/\s/g, ""));
  const [tried, setTried] = useState(false);
  const cents = parseAmount(amount) ?? 0;
  const invalid = cents <= 0 || cents > m.net;

  function submit() {
    setTried(true);
    if (invalid) return document.getElementById("rf-v")?.focus();
    save.refundBooking(booking.id, { id, amount: cents }, `Zwrot ${money(cents)} · koszt wyjazdu niższy`);
    onClose();
  }

  return (
    <SportDialog
      title="Zapisz zwrot"
      description={booking.title}
      className="w-[min(520px,calc(100vw-32px))]"
      onClose={onClose}
      actions={
        <Button className="px-4" onClick={submit}>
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
            onKeyDown={(e) => e.key === "Enter" && submit()}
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
