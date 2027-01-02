import "server-only";

import { oneLine } from "@/features/assistant/context/facts";
import { hearsAboutPerson, isMemoryOpen } from "@/features/assistant/memory/about-person-switch";
import { HEALTH_SOURCES, looksSecret } from "@/features/assistant/memory/goals";
import { loadMemories, MAX_MEMORIES } from "@/features/assistant/memory/memory-store";
import { quoteIsIn, sentenceOf } from "@/features/assistant/memory/quote";
import type { Connection, Reach } from "@/features/mcp/connection";
import type { ProgramRules } from "@/features/mcp/program-rules";
import { splitNames } from "./attachments";
import { offerOf, type Offer } from "./offer";

// A note from a conversation can be about health, so the AI hears it only with a module with health data (goals.ts).
// Without one it would offer to remember what it never gets back.
export const canOfferMemory = ({ sources = [], ...person }: Partial<Pick<Connection, "userId" | "aboutPerson" | "sources">>): boolean => hearsAboutPerson(person) && sources.some((source) => HEALTH_SOURCES.includes(source));

// Saves nothing in the memory: the person decides with the button under the answer. Returns what the AI is told.
export async function offerMemory(connection: Reach, { conversationId, messageId }: Pick<ProgramRules, "conversationId" | "messageId">, { text, quote }: { text: string; quote: string }): Promise<string> {
  const { supabase, changer, userId } = connection;
  const [questions, memories, isOpen] = await Promise.all([
    supabase.from("assistant_messages").select("id, text, details").eq("conversation_id", conversationId).eq("user_id", userId).eq("role", "user").order("seq", { ascending: false }),
    loadMemories(supabase, userId),
    isMemoryOpen(supabase, connection),
  ]);
  if (questions.error) throw new Error(`Desktop AI questions not read: ${questions.error.code}`);
  const question = questions.data[0];
  if (!isOpen || !question) return "Ta osoba wyłączyła pamięć. Nic nie proponuj i nie pisz o tym.";
  // Whether another sentence means the same cannot be checked here, so one refusal ends the offers of the conversation
  if (questions.data.some((row) => offerOf(row)?.refused)) return "Ta osoba nie chciała czegoś zapamiętać w tej rozmowie. Nic więcej nie proponuj i nie pisz o tym.";
  const line = oneLine(text);
  // The names of files are not the words of the person
  const said = splitNames(question.text).text;
  if (!line || !quoteIsIn(quote, said)) return "Nic nie zaproponowano. Fragment musi stać dosłownie w wiadomości, na którą odpowiadasz.";
  if (looksSecret(line) || looksSecret(sentenceOf(quote, said) ?? quote)) return "Nic nie zaproponowano: to wygląda na hasło, numer karty albo klucz, a takich rzeczy tu nie zapisujemy.";
  if (memories.some((memory) => memory.text === line)) return "To jest już zapamiętane. Nie pisz o tym.";
  if (memories.length >= MAX_MEMORIES) return "Nic nie zaproponowano: pamięć jest pełna. Nie pisz o tym.";
  const offer: Offer = { text: line, answerId: messageId };
  const { error } = await changer.from("assistant_messages").update({ details: { ...(question.details as object | null), offer } }).eq("id", question.id).eq("user_id", userId);
  if (error) throw new Error(`Desktop AI offer not saved: ${error.code}`);
  return "Pod odpowiedzią pojawi się pytanie, czy to zapamiętać. Nic nie jest jeszcze zapisane. Nie pisz o tym i nie pytaj o to w tekście.";
}
