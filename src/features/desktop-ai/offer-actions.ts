"use server";

import type { SupabaseClient } from "@supabase/supabase-js";

import { idSchema } from "@/features/calendar/schemas";
import { isMemoryOpen } from "@/features/assistant/memory/about-person-switch";
import { looksSecret } from "@/features/assistant/memory/goals";
import { MAX_MEMORIES, MAX_MEMORY_CHARS, type MemoryView } from "@/features/assistant/memory/memory-store";
import type { ActionResult } from "@/lib/action-result";
import { refreshApp } from "@/lib/refresh-app";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { openProgram } from "./connection";
import { offerOf } from "./offer";

const NOT_SAVED = { ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." } as const;
const GONE = { ok: false, message: "Tego pytania już nie ma." } as const;
const FULL = { ok: false, message: `Pamięć mieści ${MAX_MEMORIES} rzeczy. Zapomnij coś innego i spróbuj ponownie.` } as const;
const MEMORY_OFF = { ok: false, message: "Pamięć dla AI jest wyłączona. Włączysz ją w Ustawieniach." } as const;
const NO_HEALTH = { ok: false, message: "Zapiszesz to po zgodzie na dane o zdrowiu." } as const;

// The question with the offer under this answer
async function findOffer(supabase: SupabaseClient<Database>, userId: string, answerId: string) {
  const answer = await supabase.from("assistant_messages").select("conversation_id").eq("id", answerId).eq("user_id", userId).maybeSingle();
  if (answer.error) throw new Error(answer.error.code);
  if (!answer.data) return null;
  const conversationId = answer.data.conversation_id;
  const questions = await supabase.from("assistant_messages").select("id, details").eq("conversation_id", conversationId).eq("user_id", userId).eq("role", "user").order("seq", { ascending: false });
  if (questions.error) throw new Error(questions.error.code);
  for (const question of questions.data) {
    const offer = offerOf(question);
    if (offer?.answerId === answerId) return { question, offer, conversationId };
  }
  return null;
}

async function signedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, userId: data.user.id } : null;
}

const failed = (error: unknown) => {
  console.error("Memory offer:", error instanceof Error ? error.message : "unknown");
  return NOT_SAVED;
};

// "Zapamiętaj". The text comes from the server, where it was checked against the words of the person.
export async function keepOffer(answerId: string): Promise<{ ok: true; memory: MemoryView } | { ok: false; message: string }> {
  const session = await signedIn();
  if (!session || !idSchema.safeParse(answerId).success) return NOT_SAVED;
  const { supabase, userId } = session;
  try {
    // The card can be older than the withdrawn consent or the switched off memory
    const program = await openProgram(supabase, userId);
    if (program.error) return failed(new Error(program.error.code));
    if (!(await isMemoryOpen(supabase, { userId, aboutPerson: program.data?.about_person ?? false }))) return MEMORY_OFF;
    const found = await findOffer(supabase, userId, answerId);
    if (!found || found.offer.refused) return GONE;
    const { offer: { text }, conversationId } = found;
    // The person can write to the row past the app
    if ([...text].length > MAX_MEMORY_CHARS || looksSecret(text)) return GONE;
    const [profile, memories] = await Promise.all([
      supabase.from("profiles").select("health_consent").eq("user_id", userId).maybeSingle(),
      supabase.from("assistant_memories").select("id").eq("user_id", userId),
    ]);
    if (profile.error || memories.error) return failed(new Error((profile.error ?? memories.error)!.code));
    // A note from a conversation can be about health
    if (profile.data?.health_consent === false) return NO_HEALTH;
    if (memories.data.filter(({ id }) => id !== answerId).length >= MAX_MEMORIES) return FULL;
    const createdAt = new Date().toISOString();
    // With the id of the answer, so a second click or another window does not save it twice
    const { error } = await supabase.from("assistant_memories").upsert({ id: answerId, user_id: userId, text, kind: "plain", origin: "chat", conversation_id: conversationId, message_id: answerId, created_at: createdAt }, { onConflict: "id", ignoreDuplicates: true });
    if (error) return failed(new Error(error.code));
    refreshApp();
    return { ok: true, memory: { id: answerId, text, messageId: answerId, conversationId, conversationTitle: null, createdAt, kind: "plain", origin: "chat" } };
  } catch (error) {
    return failed(error);
  }
}

// "Nie": it does not come back in this conversation
export async function refuseOffer(answerId: string): Promise<ActionResult> {
  const session = await signedIn();
  if (!session || !idSchema.safeParse(answerId).success) return NOT_SAVED;
  const { supabase, userId } = session;
  try {
    const found = await findOffer(supabase, userId, answerId);
    if (!found) return { ok: true };
    const { question, offer } = found;
    const { error } = await supabase.from("assistant_messages").update({ details: { ...(question.details as object), offer: { ...offer, refused: true } } }).eq("id", question.id).eq("user_id", userId);
    if (error) return failed(new Error(error.code));
    // Saved before, in another window or by a click whose reply was lost
    const gone = await supabase.from("assistant_memories").delete().eq("id", answerId).eq("user_id", userId);
    return gone.error ? failed(new Error(gone.error.code)) : { ok: true };
  } catch (error) {
    return failed(error);
  }
}
