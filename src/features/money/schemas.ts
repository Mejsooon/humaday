// Amounts in cents.
import { z } from "zod";

import { idSchema, isoDateSchema } from "@/features/calendar/schemas";
import { CATEGORY_COLORS } from "./model";

export { idSchema };

const MAX_CENTS = 999_999_999;

// The action checks the upper bound "today" (the profile's time zone)
export const INVALID_DATE = "Data od 01.01.2000 do dziś.";
export const INVALID_AMOUNT = "Wpisz kwotę większą od zera, np. 24,50.";
export const NO_DESCRIPTION = "Dodaj krótki opis, np. nazwę sklepu.";

export const expenseInputSchema = z.object({
  amount: z.number().int().min(1, INVALID_AMOUNT).max(MAX_CENTS, "Za duża kwota."),
  date: isoDateSchema.refine((d) => d >= "2000-01-01", INVALID_DATE),
  description: z.string().trim().min(1, NO_DESCRIPTION).max(200, "Opis może mieć maksymalnie 200 znaków."),
  categoryId: idSchema,
});

export const categoryInputSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1, "Podaj nazwę kategorii.").max(40, "Nazwa może mieć maksymalnie 40 znaków."),
  // The same list as in the database
  color: z.enum(CATEGORY_COLORS.map((c) => c.key) as [string, ...string[]], { error: "Wybierz kolor z listy." }),
});

// Undo objects come back from the browser. Here are the fields read by undo_money_category.
export const categoryUndoSchema = z
  .object({
    id: idSchema,
    created: z.boolean(),
    before: z.object({ name: z.string(), color: z.string() }).nullable(),
    month: isoDateSchema,
    limit_before: z.object({ amount: z.number().nullable() }).nullable(),
  })
  .refine((u) => u.created === (u.before === null));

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
