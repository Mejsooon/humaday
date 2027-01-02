import { z } from "zod";

import { SOURCES, type SourceKey } from "./sources";

// The place on the screen that a question is about
const sourceKeys = Object.keys(SOURCES) as [SourceKey, ...SourceKey[]];
// Also used on reading: a user can edit their own rows
export const aboutSchema = z.object({
  module: z.enum(sourceKeys),
  label: z.string().trim().min(1).max(80),
  detail: z.string().trim().min(1).max(200).optional(),
  ref: z.string().regex(/^#[0-9a-f]{4,12}$/).optional(),
});
export type AskAbout = z.infer<typeof aboutSchema>;
