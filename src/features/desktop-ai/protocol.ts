// What the page and the routes of /api/program send each other
import { z } from "zod";

import { aboutSchema, storable } from "@/features/assistant/ask-about";
import type { ChangeView } from "@/features/assistant/changes/change-store";
import type { ChatMessage } from "@/features/assistant/chat-core";
import { MAX_QUESTION_CHARS } from "@/features/assistant/instructions";
import type { AiKey, AiTurn } from "@/lib/desktop";
import { MAX_FILES, MAX_NAME_CHARS, splitNames } from "./attachments";

export const AI_KEYS = ["chatgpt", "claude", "gemini"] as const satisfies readonly AiKey[];
// Another site cannot add it to a request without asking first
export const PROGRAM_HEADER = "x-humaday-program";
// The answer that the AI is writing now
export const MESSAGE_HEADER = "x-humaday-message";

const id = z.uuid();
// At its end can be the names of files, and only the names: what is in them never comes to the server
const questionText = z.string().trim().min(1).superRefine((value, context) => {
  const { text, names } = splitNames(value);
  if (text.length > MAX_QUESTION_CHARS || names.length > MAX_FILES || names.some((name) => [...name].length > MAX_NAME_CHARS)) context.addIssue({ code: "too_big", origin: "string", maximum: MAX_QUESTION_CHARS, input: value });
});

export const questionBody = z.discriminatedUnion("kind", [
  // about: the place on the screen that a new conversation starts from
  // greeted: the greeting that was on the screen above the first question, true from a page opened before 2027-01-02. The
  // server writes its text itself and only compares.
  z.object({ kind: z.literal("new"), ai: z.enum(AI_KEYS), text: z.string().transform(storable).pipe(questionText), conversationId: id.optional(), greeted: z.union([z.literal(true), z.string().max(2000)]).optional(), about: aboutSchema.optional() }),
  z.object({ kind: z.literal("again"), conversationId: id }),
]);
export type QuestionBody = z.infer<typeof questionBody>;
// text: the question for the AI, as saved and with its place. history: what came before it, the oldest first
export type QuestionReply = { conversationId: string; title: string; userMessageId: string; messageId: string; text: string; history: AiTurn[] };

export const answerBody = z.object({ messageId: id, text: z.string().transform(storable), status: z.enum(["done", "stopped", "error"]) });
export type AnswerBody = z.infer<typeof answerBody>;
export type AnswerReply = { message: ChatMessage; changes: ChangeView[] };

export type RefusalCode = "signed-out" | "not-connected" | "not-adult" | "off" | "missing" | "invalid" | "too-long" | "failed";
export type Refusal = { code: RefusalCode };
