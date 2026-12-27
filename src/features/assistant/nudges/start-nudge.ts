// A notification "zmienimy coś w planie?" opens a conversation that does not exist yet. Its id is the id of the nudge, so the
// first opening makes it here, with a first message of the assistant that is written while the person waits.
import "server-only";

import { loadTripProfile } from "@/features/travel/load-travel";
import { hasConsent, loadAccess, type Access } from "../access";
import { errorText } from "../error-text";
import { loadConversation, type AnswerDetails, type Conversation } from "../load-conversations";
import { GOAL_AREAS } from "../memory/goals";
import { loadModelMemories } from "../memory/memory-store";
import { reserveNudge } from "../requests";
import { isReadable } from "../returns/return-store";
import type { Db } from "../returns/shown-card";
import { askModel } from "../returns/write-return";
import { isAssistantOn } from "../simple/is-on";
import type { Question } from "../simple/plans/question";
import type { SourceKey } from "../sources";
import { titleOf } from "../store-question";
import { factsSchema, nudgeQuestion, readyMessage, type NudgeFacts } from "./nudge-text";

type Nudge = { id: string; facts: NudgeFacts; goal: string; sources: SourceKey[] };

const isAllowed = (access: Access, nudge: Pick<Nudge, "facts" | "sources">) =>
  access.enabled && hasConsent(access) && access.returnsOn && isReadable(nudge, access.sources) && (!("goalId" in nudge.facts) || access.memoryOn);

// null = there is no such nudge, or its goal was forgotten, or something that it is about is switched off
async function loadNudge(supabase: Db, userId: string, id: string): Promise<(Nudge & { isOpened: boolean }) | null> {
  const { data, error } = await supabase.from("assistant_nudges").select("topic, facts, opened_at").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`Assistant nudge: ${error.code}`);
  const parsed = factsSchema.safeParse(data?.facts);
  if (!data || !parsed.success) return null;
  const facts = parsed.data;
  const goal = "goalId" in facts ? (await loadModelMemories(supabase, userId)).find((memory) => memory.id === facts.goalId) : null;
  if (goal === undefined) return null;
  const sources: SourceKey[] = facts.kind === "budget" ? ["money", "travel"] : goal ? (goal.area ? [GOAL_AREAS[goal.area].source] : []) : [data.topic.startsWith("training:") ? "sport" : "calendar"];
  const nudge = { id, facts, goal: goal?.text ?? "", sources };
  return isAllowed(await loadAccess(supabase, userId), nudge) ? { ...nudge, isOpened: data.opened_at !== null } : null;
}

type Said = { text: string; ask: Question | null; sources: SourceKey[]; counts: AnswerDetails["counts"]; goals?: AnswerDetails["goals"] };

// Only a message that still waits, so a second writer changes nothing
async function finishMessage(supabase: Db, userId: string, nudge: Nudge, said: Said | null) {
  const ready = readyMessage(nudge.facts, nudge.goal);
  const { text, ask, sources, counts, goals } = said ?? { text: ready.text, ask: null, sources: nudge.sources, counts: [], goals: undefined } satisfies Said;
  const details: AnswerDetails = { citations: {}, counts, suggestions: [], unverified: [], self: true, ask: ask ?? ready.ask, ...(goals?.length && { goals }) };
  const { error } = await supabase.from("assistant_messages").update({ status: "done", text, sources, details }).eq("id", nudge.id).eq("user_id", userId).eq("status", "pending");
  if (error) throw new Error(`Assistant nudge message: ${error.code}`);
}

// Never throws: whatever goes wrong with the model, the person gets the ready sentence with its question
async function writeNudge(supabase: Db, userId: string, nudge: Nudge): Promise<void> {
  let said: Said | null = null;
  try {
    const reservation = isAssistantOn() ? await reserveNudge(userId, nudge.id) : null;
    if (reservation?.ok) {
      const now = new Date();
      const { timezone, today, nowMin } = await loadTripProfile(supabase, userId, now);
      const asked: Question[] = [];
      const answer = await askModel(
        { supabase, userId, conversationId: nudge.id, sources: nudge.sources, moment: { now, timezone, today, nowMin } },
        nudgeQuestion(nudge.facts, nudge.goal),
        reservation.id,
        { kind: "nudge", ask: (question) => void asked.push(question) },
      );
      if (answer) said = { ...answer, ask: asked.at(-1) ?? null };
    }
  } catch (error) {
    console.error("Assistant nudge failed", errorText(error));
  }
  try {
    await finishMessage(supabase, userId, nudge, said);
  } catch (error) {
    console.error("Assistant nudge not saved", errorText(error));
  }
}

// Like loadConversation, and also starts or repairs the conversation of a nudge. later: runs after the response.
export async function openConversationOf(supabase: Db, userId: string, id: string, later: (work: () => Promise<void>) => void): Promise<Conversation | null> {
  const conversation = await loadConversation(supabase, userId, id);
  const [first, second] = conversation?.messages ?? [];
  const isCutOff = first?.id === id && !second && first.status === "error";
  if (conversation && first && !isCutOff) return conversation;
  const nudge = await loadNudge(supabase, userId, id).catch((error) => {
    // An empty or unfinished conversation is still worth more than a page with an error
    if (!conversation) throw error;
    console.error("Assistant nudge not read", errorText(error));
    return null;
  });
  // Opened before and gone: it was deleted
  if (!nudge || (nudge.isOpened && !conversation)) return conversation;

  if (isCutOff) {
    // The function that wrote it was killed
    await finishMessage(supabase, userId, nudge, null);
    return loadConversation(supabase, userId, id, { isAgain: true });
  }
  const now = new Date().toISOString();
  if (!conversation) {
    const { error } = await supabase.from("assistant_conversations").insert({ id, user_id: userId, title: titleOf(nudge.facts.title), sources: nudge.sources, last_message_at: now, opened_at: now });
    // 23505: opened at the same time in another window
    if (error && error.code !== "23505") throw new Error(`Assistant nudge conversation: ${error.code}`);
  }
  // Also for a conversation from an attempt that stopped before this, or it would come back after it is deleted
  if (!nudge.isOpened) {
    const { error } = await supabase.from("assistant_nudges").update({ opened_at: now }).eq("id", id).eq("user_id", userId);
    if (error) throw new Error(`Assistant nudge not opened: ${error.code}`);
  }
  const { error } = await supabase.from("assistant_messages").insert({ id, conversation_id: id, user_id: userId, role: "assistant", status: "pending", text: "", details: { citations: {}, counts: [], suggestions: [], unverified: [], self: true } });
  if (error && error.code !== "23505") throw new Error(`Assistant nudge message: ${error.code}`);
  // The one whose row it is also writes it
  if (!error) later(() => writeNudge(supabase, userId, nudge));
  return loadConversation(supabase, userId, id, { isAgain: true });
}
