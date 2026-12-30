"use client";

import { SportDialog } from "@/features/sport/sport-dialog";
import { tripMoney } from "./model";

export type PaidDialogProps = {
  title: string;
  name: string;
  paidIn: number;
  refunded?: number;
  currency: string;
  onDelete: (keep: boolean) => void;
  onClose: () => void;
};

// Deleting a booking or a plan point that is already paid: what happens to the payment
export function DeletePaidDialog({ title, name, paidIn, refunded = 0, currency, onDelete, onClose }: PaidDialogProps) {
  const money = (cents: number) => tripMoney(cents, currency);
  const choices = [
    {
      keep: true,
      title: "Zostaw zapłatę",
      hint: paidIn > refunded ? "Pieniądze nie wróciły. Kwota przejdzie do „Innych wydatków” wyjazdu." : "Wpłata i zwrot przejdą do „Innych wydatków” wyjazdu.",
    },
    { keep: false, title: "Usuń też zapłatę", hint: "Wpis był pomyłką. Koszt wyjazdu się poprawi." },
  ];
  return (
    <SportDialog
      title={title}
      description={`${name} · zapłacone ${money(paidIn)}${refunded ? ` · zwrot ${money(refunded)}` : ""}`}
      pending={false}
      onClose={onClose}
      actions={null}
      className="w-[min(520px,calc(100vw-32px))]"
    >
      {choices.map((choice) => (
        <button
          key={choice.title}
          type="button"
          onClick={() => onDelete(choice.keep)}
          className="w-full cursor-pointer rounded-[8px] border border-black/[.07] bg-white px-[18px] py-4 text-left outline-none hover:border-[#c4c4cc] focus-visible:shadow-focus"
        >
          <b className="block leading-5 font-medium">{choice.title}</b>
          <span className="mt-px block text-xs leading-4 text-muted-foreground">{choice.hint}</span>
        </button>
      ))}
    </SportDialog>
  );
}
