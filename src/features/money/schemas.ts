// Amounts in cents.
import { z } from "zod";

import { idSchema, isoDateSchema } from "@/features/calendar/schemas";

const MAX_CENTS = 999_999_999;

export const subInputSchema = z.object({
  // The name goes to a transaction's description, which has up to 200 characters
  name: z.string().trim().min(1, "Podaj nazwę, np. Netflix.").max(200, "Nazwa może mieć maksymalnie 200 znaków."),
  price: z.number().int().min(1, "Podaj cenę większą od zera, np. 29,99.").max(MAX_CENTS, "Za duża kwota."),
  cycle: z.enum(["month", "year"]),
  next: isoDateSchema,
  // the id of an option of the "Kategoria" field, not of a row
  kindId: z.string().nullable(),
  remind: z.boolean(),
});

export const subUndoSchema = z.object({
  rowId: idSchema,
  at: z.string().datetime({ offset: true }),
  values: z.record(z.string(), z.unknown()),
  remind: z.boolean(),
  accountId: idSchema.nullable(),
});
