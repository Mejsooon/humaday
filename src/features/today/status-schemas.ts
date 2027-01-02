// Arguments of status-actions.ts, apart from it because a "use server" file exports only actions. The phone's list of
// functions checks them too.
import { z } from "zod";

import { idSchema, isoDateSchema } from "@/features/calendar/schemas";

export const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";

const reasonSchema = z.enum(["no_time", "tired", "unexpected", "forgot"]).nullable().optional();
const slotSchema = z.object({ date: isoDateSchema, startMin: z.number().int().min(0).max(1439) });

export const setBlockStatusSchema = z
  .object({
    blockId: idSchema,
    date: isoDateSchema,
    status: z.enum(["done", "partial", "missed"]).nullable(),
    reason: reasonSchema,
    at: z.iso.datetime().optional(),
    // As in changeOccurrenceSchema
    currentDay: z.boolean().optional(),
  })
  .refine((s) => !s.reason || s.status === "missed", { message: SAVE_ERROR });

export const moveOccurrenceSchema = z.object({
  blockId: idSchema,
  date: isoDateSchema,
  to: slotSchema,
  scope: z.enum(["all", "rest"]),
  newId: idSchema.optional(),
  currentDay: z.boolean().optional(),
});

export const saveDaySummarySchema = z.object({
  items: z
    .array(
      z
        .object({
          blockId: idSchema,
          date: isoDateSchema,
          status: z.enum(["done", "missed", "move"]),
          reason: reasonSchema,
          to: slotSchema.optional(),
          // "rest" moves only the open tasks; missing = the whole block
          scope: z.enum(["all", "rest"]).optional(),
          newId: idSchema.optional(),
        })
        .refine((p) => (!p.reason || p.status === "missed") && (p.status !== "move" || p.to !== undefined), {
          message: SAVE_ERROR,
        }),
    )
    .min(1)
    .max(200),
});

export const occurrenceKeySchema = z.object({ blockId: idSchema, date: isoDateSchema });

export const finishBlockSchema = occurrenceKeySchema.extend({
  status: z.enum(["done", "partial", "missed"]),
  // Open tasks: move to the occurrence `to` or delete
  rest: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("move"), to: occurrenceKeySchema }),
      z.object({ kind: z.literal("delete") }),
    ])
    .nullable(),
});

export const templateSchema = z.object({ items: z.array(occurrenceKeySchema).min(1).max(50) });
