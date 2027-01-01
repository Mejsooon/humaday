import type { z } from "zod";

// What the server would refuse, checked before a dialog closes. "" = nothing.
export const inputError = (schema: z.ZodType, input: unknown) => schema.safeParse(input).error?.issues[0]?.message ?? "";
