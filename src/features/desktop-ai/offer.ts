// "Zapamiętać to na przyszłość?" under an answer. It is kept with the question, because the text comes from there and
// nothing else writes to a question while its answer is being made.
import { z } from "zod";

const offerSchema = z.object({ text: z.string().min(1), answerId: z.string(), refused: z.literal(true).optional() });
export type Offer = z.infer<typeof offerSchema>;

type Row = { details: unknown };
export const offerOf = ({ details }: Row): Offer | null => offerSchema.safeParse((details as { offer?: unknown } | null)?.offer).data ?? null;

// The answers with a question to remember something, without the refused ones
export const openOffers = (questions: Row[]): Map<string, string> =>
  new Map(questions.flatMap((question) => {
    const offer = offerOf(question);
    return offer && !offer.refused ? [[offer.answerId, offer.text] as const] : [];
  }));
