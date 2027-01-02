"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { idSchema, isoDateSchema } from "@/features/calendar/schemas";
import { addDays } from "@/features/calendar/view-range";
import { loadTripProfile } from "@/features/travel/load-travel";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { CONSENT_VERSION, hasConsent, loadAccess, type Access } from "./access";
import { oneLine } from "./context/facts";
import type { AddressForm } from "./instructions";
import { MESSAGE_COLUMNS, toMessage } from "./load-conversations";
import { isAboutPersonFor } from "./memory/about-person-switch";
import { AREA_KEYS, goalSchema, LINK_KINDS, looksSecret, MAX_GOALS, MEMORY_KINDS, ORIGINS, type GoalInput } from "./memory/goals";
import { TONE_KEYS, type Tone } from "./memory/tones";
import { goalColumns, MAX_MEMORIES, MAX_MEMORY_CHARS, restoreMemories as restoreStoredMemories, type MemoryView } from "./memory/memory-store";
import { dropReturn as dropStoredReturn, endReturn as endStoredReturn, isReturnDate, MAX_RETURN_CHARS, setReturnDate, storeReturn } from "./returns/return-store";
import { changeableModules, CHANGES, healthModules, MODULES, offeredModules, SOURCES, type ChangeModule, type ReadModule, type SourceKey } from "./sources";

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
const DELETE_ERROR = "Nie udało się usunąć. Spróbuj ponownie.";
const CONSENT_CHANGED = "Zgody zmieniły się w innym oknie. Sprawdź i wybierz jeszcze raz.";
const CONSENT_OUTDATED = "Treść zgody właśnie się zmieniła. Odśwież stronę i wybierz jeszcze raz.";
// Only a phone gets here: the web asks before it saves
const NOT_AGREED = "Ta zgoda ma teraz osobne pole, którego na telefonie jeszcze nie ma. Daj ją w przeglądarce na komputerze.";
const NO_MESSAGE = "Nie znaleziono wiadomości.";
const NO_CONVERSATION = "Nie znaleziono rozmowy.";
const NO_CARD = "Tej karty już nie ma.";
const SECRET = "To wygląda na hasło, numer karty albo klucz. Takich rzeczy tu nie zapisujemy.";
const FULL = `Pamięć mieści ${MAX_MEMORIES} rzeczy. Zapomnij coś innego i spróbuj ponownie.`;
const FULL_GOALS = `Możesz mieć ${MAX_GOALS} celów. Zapomnij jeden i spróbuj ponownie.`;
const NO_MEMORY = "Tego już nie ma na liście.";
// A return for data that never comes ends without a card
const DATA_EXPIRES_DAYS = 60;

const ratingSchema = z.enum(["up", "down"]).nullable();
const sourcesSchema = z.array(z.enum(Object.keys(SOURCES) as [SourceKey, ...SourceKey[]])).max(20);
const addressFormSchema = z.enum(["neutral", "m", "f"] satisfies AddressForm[]);
const modulesSchema = z.array(z.enum(Object.keys(MODULES) as [ReadModule, ...ReadModule[]])).max(20);
const memorySchema = z.string().transform(oneLine).pipe(z.string().min(1).max(MAX_MEMORY_CHARS));
const restoredSchema = z
  .array(z.object({
    id: idSchema, text: memorySchema, messageId: idSchema.nullable(), conversationId: idSchema.nullable(), createdAt: z.iso.datetime({ offset: true }),
    // An older phone does not send these
    kind: z.enum(MEMORY_KINDS).optional(), reason: memorySchema.nullish(), isMain: z.boolean().optional(), area: z.enum(AREA_KEYS).nullish(), linkKind: z.enum(LINK_KINDS).nullish(), linkId: idSchema.nullish(),
    targetAmount: z.number().positive().nullish(), targetOn: isoDateSchema.nullish(), origin: z.enum(ORIGINS).optional(), confirmedAt: z.iso.datetime({ offset: true }).nullish(),
  }))
  .min(1)
  .max(MAX_MEMORIES);
const agreedSchema = z.object({ data: z.boolean(), health: z.boolean() });
const changesSchema = z.array(z.enum(Object.keys(CHANGES) as [ChangeModule, ...ChangeModule[]])).max(20);

async function session(): Promise<{ supabase: SupabaseClient<Database>; userId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

type Reply = { data?: unknown[] | null; error: { code: string } | null };

// missing: the message when no row was changed
function finish({ data, error }: Reply, failed: string, missing?: string): ActionResult {
  if (error) {
    console.error("Assistant action:", error.code);
    return { ok: false, message: failed };
  }
  if (missing && !data?.length) return { ok: false, message: missing };
  refreshApp();
  return { ok: true };
}

// The question still counts: the cost is already there
export async function stopAnswer(messageId: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(messageId).success) return { ok: false, message: NO_MESSAGE };
  const reply = await supabase.from("assistant_messages").update({ status: "stopped", text: "" }).eq("id", messageId).eq("user_id", userId).eq("status", "pending").select("id");
  return finish(reply, SAVE_ERROR, "Ta odpowiedź jest już zakończona.");
}

export async function rateAnswer(messageId: string, rating: "up" | "down" | null): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(messageId).success || !ratingSchema.safeParse(rating).success) return { ok: false, message: NO_MESSAGE };
  const reply = await supabase.from("assistant_messages").update({ rating }).eq("id", messageId).eq("user_id", userId).eq("role", "assistant").eq("status", "done").select("id");
  return finish(reply, SAVE_ERROR, NO_MESSAGE);
}

// What the assistant may really read is decided again with every question
export async function setConversationSources(id: string, sources: SourceKey[]): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = sourcesSchema.safeParse(sources);
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CONVERSATION };
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  const reply = await supabase.from("assistant_conversations").update({ sources: [...new Set(parsed.data)] }).eq("id", id).eq("user_id", userId).select("id");
  return finish(reply, SAVE_ERROR, NO_CONVERSATION);
}

export async function openConversation(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CONVERSATION };
  const reply = await supabase.from("assistant_conversations").update({ opened_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).select("id");
  // The card of the day says the same, so it has been seen. Best effort: it can still be closed on the today screen.
  const { error } = await supabase.from("assistant_returns").update({ state: "done" }).eq("conversation_id", id).eq("user_id", userId).eq("state", "ready");
  if (error) console.error("Assistant action:", error.code);
  return finish(reply, SAVE_ERROR, NO_CONVERSATION);
}

// Which grammatical forms the assistant uses when it writes to this person
export async function saveAddressForm(form: AddressForm): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = addressFormSchema.safeParse(form);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  return finish(await supabase.from("profiles").update({ address_form: parsed.data }).eq("user_id", userId).select("user_id"), SAVE_ERROR, SAVE_ERROR);
}

// At once and for good, without the trash
export async function deleteConversation(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CONVERSATION };
  return finish(await supabase.from("assistant_conversations").delete().eq("id", id).eq("user_id", userId), DELETE_ERROR);
}

export async function deleteAllConversations(): Promise<ActionResult> {
  const { supabase, userId } = await session();
  return finish(await supabase.from("assistant_conversations").delete().eq("user_id", userId).is("ai", null), DELETE_ERROR);
}

type Decision = "same" | "changed" | "not-agreed" | { consent_version?: number; read_modules?: ReadModule[]; change_modules?: ChangeModule[]; web_search?: boolean };

// decide gets the stored consent and says what to write. A second look only after somebody else has written in between.
async function writeConsent(decide: (access: Access) => Decision): Promise<ActionResult> {
  const { supabase, userId } = await session();
  for (let attempt = 1; attempt <= 3; attempt++) {
    const access = await loadAccess(supabase, userId).catch((error: Error) => {
      console.error(error.message);
      return null;
    });
    if (!access) return { ok: false, message: SAVE_ERROR };
    const decision = decide(access);
    // Also when the reply to an earlier try was lost
    if (decision === "same") return finish({ error: null }, SAVE_ERROR);
    if (decision === "changed") return { ok: false, message: CONSENT_CHANGED };
    if (decision === "not-agreed") return { ok: false, message: NOT_AGREED };

    const values = { consented_at: new Date().toISOString(), ...decision };
    const settings = supabase.from("assistant_settings");
    let reply: Reply;
    if (access.hasSettings) {
      // Every write changes consented_at, so it tells whether the row is still the one read above
      const update = settings.update(values).eq("user_id", userId);
      reply = await (access.consentedAt === null ? update.is("consented_at", null) : update.eq("consented_at", access.consentedAt)).select("user_id");
    } else reply = await settings.insert({ user_id: userId, ...values }).select("user_id");
    const changedMeanwhile = reply.error?.code === "23505" || (!reply.error && !reply.data?.length);
    if (!changedMeanwhile) return finish(reply, SAVE_ERROR);
  }
  return { ok: false, message: CONSENT_CHANGED };
}

const sameList = (a: readonly string[] | null, b: readonly string[] | null) => (a && b ? a.join() === b.join() : a === b);

// An empty list is a consent to talk without any data. before: what the screen showed, null = no consent, and then it
// also told where the data goes. The write happens only when that is still true, so a window opened earlier can neither
// bring back a withdrawn consent nor switch a module on again. allowChanges: only with a new consent, the chosen modules
// may also be changed; later saveChangeModules decides. version: of the text on the screen, because nobody can agree to
// another one than they saw. allowWeb: the same for the search, and later saveWebSearch. agreed: what was
// agreed to on the screen. A new consent needs data, and a module with health data that was not read before needs health.
export async function saveConsent(readModules: ReadModule[], before: ReadModule[] | null, version: number, allowChanges = false, allowWeb = false, agreed: { data: boolean; health: boolean } = { data: false, health: false }): Promise<ActionResult> {
  const [parsed, parsedBefore, parsedAllowed, parsedAgreed] = [modulesSchema.safeParse(readModules), modulesSchema.nullable().safeParse(before), z.tuple([z.boolean(), z.boolean()]).safeParse([allowChanges, allowWeb]), agreedSchema.safeParse(agreed)];
  if (!parsed.success || !parsedBefore.success || !parsedAllowed.success || !parsedAgreed.success) return { ok: false, message: SAVE_ERROR };
  if (version !== CONSENT_VERSION) return { ok: false, message: CONSENT_OUTDATED };

  return writeConsent((access) => {
    // Modules that are not on the account are on no screen
    const offered = offeredModules(access.accountModules);
    const visible = (modules: readonly string[] | null) => modules && offered.filter((key) => modules.includes(key));
    const next = visible(parsed.data)!;
    const current = hasConsent(access) ? visible(access.readModules) : null;
    const changeable = changeableModules(next);
    const isNew = parsedBefore.data === null;
    const changes = isNew ? (parsedAllowed.data[0] ? changeable : []) : access.changeModules.filter((key) => changeable.includes(key));
    const web = isNew ? parsedAllowed.data[1] : access.webSearch;
    if (sameList(current, next) && sameList(access.changeModules, changes) && access.webSearch === web) return "same";
    if (!sameList(current, visible(parsedBefore.data))) return "changed";
    if (isNew && !parsedAgreed.data.data) return "not-agreed";
    if (healthModules(next).some((key) => !current?.includes(key)) && !parsedAgreed.data.health) return "not-agreed";
    return { consent_version: CONSENT_VERSION, read_modules: next, change_modules: changes, web_search: web };
  });
}

// before: what the screen showed. Only modules that the assistant may read, and only with a consent.
export async function saveChangeModules(changeModules: ChangeModule[], before: ChangeModule[]): Promise<ActionResult> {
  const [parsed, parsedBefore] = [changesSchema.safeParse(changeModules), changesSchema.safeParse(before)];
  if (!parsed.success || !parsedBefore.success) return { ok: false, message: SAVE_ERROR };

  return writeConsent((access) => {
    const offered = changeableModules(offeredModules(access.accountModules));
    const visible = (modules: ChangeModule[]) => offered.filter((key) => modules.includes(key));
    const next = visible(parsed.data);
    if (!hasConsent(access) || next.some((key) => !access.readModules.includes(key))) return "changed";
    if (sameList(access.changeModules, next)) return "same";
    if (!sameList(access.changeModules, visible(parsedBefore.data))) return "changed";
    return { change_modules: next };
  });
}

// before: what the screen showed, so a window opened earlier does not switch the search on again. Only with a consent.
export async function saveWebSearch(on: boolean, before: boolean): Promise<ActionResult> {
  const parsed = z.tuple([z.boolean(), z.boolean()]).safeParse([on, before]);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  return writeConsent((access) => {
    if (!hasConsent(access)) return "changed";
    if (access.webSearch === on) return "same";
    return access.webSearch === before ? { web_search: on } : "changed";
  });
}

const TALK_SWITCHES = { returnsOn: "returns_on", habitReviewOn: "habit_review_on", memoryOn: "memory_on" } as const;
const talkSwitchSchema = z.tuple([z.enum(Object.keys(TALK_SWITCHES) as [keyof typeof TALK_SWITCHES, ...(keyof typeof TALK_SWITCHES)[]]), z.boolean()]);

// The three switches of returns and memory. They only matter with a current consent (loadAccess), so the consent itself is
// left alone: no new consented_at and no entry in the consent log.
export async function saveTalkSwitch(key: keyof typeof TALK_SWITCHES, on: boolean): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = talkSwitchSchema.safeParse([key, on]);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  const values: { returns_on?: boolean; habit_review_on?: boolean; memory_on?: boolean } = { [TALK_SWITCHES[parsed.data[0]]]: parsed.data[1] };
  const reply = await supabase.from("assistant_settings").update(values).eq("user_id", userId).select("user_id");
  return finish(reply, SAVE_ERROR, SAVE_ERROR);
}

// The stores throw with the code of the database and without any contents
async function tried(save: () => Promise<unknown>): Promise<ActionResult> {
  try {
    await save();
  } catch (error) {
    console.error("Assistant action:", (error as Error).message);
    return { ok: false, message: SAVE_ERROR };
  }
  return finish({ error: null }, SAVE_ERROR);
}

// The day when the assistant comes back to the conversation
export async function setReturn(conversationId: string, date: IsoDate): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(conversationId).success) return { ok: false, message: NO_CONVERSATION };
  if (!isoDateSchema.safeParse(date).success) return { ok: false, message: SAVE_ERROR };
  return tried(async () => {
    const { today } = await loadTripProfile(supabase, userId);
    if (!isReturnDate(date, today)) throw new Error("return outside the range");
    await setReturnDate(supabase, userId, conversationId, date);
  });
}

export async function dropReturn(conversationId: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(conversationId).success) return { ok: false, message: NO_CONVERSATION };
  return tried(() => dropStoredReturn(supabase, userId, conversationId));
}

// The three buttons of the card of the day. "Odpowiedz": the conversation goes on
export async function answerReturn(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CARD };
  return finish(await supabase.from("assistant_returns").update({ state: "done" }).eq("id", id).eq("user_id", userId).eq("state", "ready"), SAVE_ERROR);
}

// "Jutro": the same text comes the next day, without preparing it again
export async function postponeReturn(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CARD };
  return tried(async () => {
    const { today } = await loadTripProfile(supabase, userId);
    const { data, error } = await supabase.from("assistant_returns").update({ due_on: addDays(today, 1), last_shown_on: null, days_shown: 0 }).eq("id", id).eq("user_id", userId).eq("state", "ready").select("id");
    if (error || data.length === 0) throw new Error(`card not postponed: ${error?.code ?? "closed"}`);
  });
}

// "Nie wracaj do tego". A reviewed habit is left out of the next reviews and stays as it is.
export async function endReturn(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_CARD };
  return tried(() => endStoredReturn(supabase, userId, id));
}

// "Daj znać, gdy się uzbiera" under an answer that had too little data: the return waits for the same data
export async function waitForData(messageId: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(messageId).success) return { ok: false, message: NO_MESSAGE };
  const messages = () => supabase.from("assistant_messages");
  const { data: row, error } = await messages().select(`${MESSAGE_COLUMNS}, conversation_id, seq`).eq("id", messageId).eq("user_id", userId).eq("role", "assistant").maybeSingle();
  if (error) return finish({ error }, SAVE_ERROR);
  const need = row && toMessage(row).details?.need;
  if (!need) return { ok: false, message: NO_MESSAGE };
  return tried(async () => {
    // What was asked, because the answer comes back to it
    const { data: question, error: questionError } = await messages().select("text").eq("conversation_id", row.conversation_id).eq("user_id", userId).eq("role", "user").lt("seq", row.seq).order("seq", { ascending: false }).limit(1).maybeSingle();
    if (questionError) throw new Error(questionError.code);
    const { today } = await loadTripProfile(supabase, userId);
    await storeReturn(supabase, userId, {
      conversation_id: row.conversation_id, message_id: messageId, kind: "data", text: [...oneLine(question?.text ?? "")].slice(0, MAX_RETURN_CHARS).join(""),
      needs: need.rows.map((r) => r.key), sources: row.sources, expires_on: addDays(today, DATA_EXPIRES_DAYS),
    });
  });
}

// How the AI talks. It needs no consent, so the row may not exist yet.
export async function saveTone(tone: Tone): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = z.enum(TONE_KEYS).safeParse(tone);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  return finish(await supabase.from("assistant_settings").upsert({ user_id: userId, tone: parsed.data }, { onConflict: "user_id" }), SAVE_ERROR);
}

// Whether any AI of the person gets the list. Also without a consent to the old assistant.
export async function saveMemoryUse(on: boolean): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = z.boolean().safeParse(on);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  return finish(await supabase.from("assistant_settings").upsert({ user_id: userId, memory_on: parsed.data }, { onConflict: "user_id" }), SAVE_ERROR);
}

// Typed in Settings, in the person's own words
export async function addMemory(text: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = memorySchema.safeParse(text);
  if (!parsed.success) return { ok: false, message: `Wpisz od 1 do ${MAX_MEMORY_CHARS} znaków.` };
  if (!isAboutPersonFor(userId)) return { ok: false, message: SAVE_ERROR };
  if (looksSecret(parsed.data)) return { ok: false, message: SECRET };
  const room = await roomLeft(supabase, userId);
  if (!room) return { ok: false, message: SAVE_ERROR };
  if (room.memories.length >= MAX_MEMORIES) return { ok: false, message: FULL };
  return finish(await supabase.from("assistant_memories").insert({ user_id: userId, text: parsed.data, kind: "plain", origin: "settings" }), SAVE_ERROR);
}

// Memory can be corrected and forgotten also without a consent and with the switch off
export async function editMemory(id: string, text: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = memorySchema.safeParse(text);
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_MEMORY };
  if (parsed.success && looksSecret(parsed.data)) return { ok: false, message: SECRET };
  if (!parsed.success) return { ok: false, message: `Wpisz od 1 do ${MAX_MEMORY_CHARS} znaków.` };
  return finish(await supabase.from("assistant_memories").update({ text: parsed.data, confirmed_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).select("id"), SAVE_ERROR, NO_MEMORY);
}

const roomLeft = async (supabase: SupabaseClient<Database>, userId: string) => {
  const [profile, memories] = await Promise.all([
    supabase.from("profiles").select("health_consent").eq("user_id", userId).maybeSingle(),
    supabase.from("assistant_memories").select("id, kind, text").eq("user_id", userId),
  ]);
  const error = profile.error ?? memories.error;
  if (error) console.error("Assistant action:", error.code);
  return error || !profile.data ? null : { health: profile.data.health_consent, memories: memories.data!, goals: memories.data!.filter((m) => m.kind === "goal") };
};

// id null = a new goal, from the settings or from "Po co Ci to?" of a new habit or project. It waits there for the consent of
// the assistant: without one nothing of it goes to the model.
export async function saveGoal(id: string | null, input: GoalInput, origin: "settings" | "habit" | "project" = "settings"): Promise<ActionResult & { id?: string }> {
  const { supabase, userId } = await session();
  const parsed = goalSchema.safeParse(input);
  if (!parsed.success || !z.enum(["settings", "habit", "project"]).safeParse(origin).success) return { ok: false, message: SAVE_ERROR };
  const { text, ...goal } = parsed.data;
  if (looksSecret(text) || looksSecret(goal.reason ?? "")) return { ok: false, message: SECRET };
  const values = { text, ...goalColumns(goal), confirmed_at: new Date().toISOString() };
  const goals = () => supabase.from("assistant_memories");
  if (id !== null) {
    if (!idSchema.safeParse(id).success) return { ok: false, message: NO_MEMORY };
    return finish(await goals().update(values).eq("id", id).eq("user_id", userId).eq("kind", "goal").select("id"), SAVE_ERROR, NO_MEMORY);
  }
  const room = await roomLeft(supabase, userId);
  if (!room) return { ok: false, message: SAVE_ERROR };
  if (room.health === false) return { ok: false, message: "Nowy cel dodasz po zgodzie na dane o zdrowiu." };
  if (room.goals.length >= MAX_GOALS) return { ok: false, message: FULL_GOALS };
  if (room.memories.length >= MAX_MEMORIES) return { ok: false, message: FULL };
  const { data, error } = await goals().insert({ ...values, user_id: userId, kind: "goal", origin }).select("id").single();
  const result = finish({ data: data && [data], error }, SAVE_ERROR);
  return result.ok ? { ...result, id: data!.id } : result;
}

export async function forgetMemory(id: string): Promise<ActionResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_MEMORY };
  return finish(await supabase.from("assistant_memories").delete().eq("id", id).eq("user_id", userId), DELETE_ERROR);
}

// Only what the screen shows, because only that can be restored
export async function forgetMemories(ids: string[]): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = z.array(idSchema).min(1).max(MAX_MEMORIES).safeParse(ids);
  if (!parsed.success) return { ok: false, message: DELETE_ERROR };
  return finish(await supabase.from("assistant_memories").delete().eq("user_id", userId).in("id", parsed.data), DELETE_ERROR);
}

// "Cofnij" after forgetting. The rows come from the screen, because on the server they are already gone.
export async function restoreMemories(rows: MemoryView[]): Promise<ActionResult> {
  const { supabase, userId } = await session();
  const parsed = restoredSchema.safeParse(rows);
  if (!parsed.success) return { ok: false, message: SAVE_ERROR };
  let full: "memories" | "goals" | null = null;
  const result = await tried(async () => void (full = await restoreStoredMemories(supabase, userId, parsed.data)));
  return full ? { ok: false, message: full === "goals" ? FULL_GOALS : FULL } : result;
}

export async function withdrawConsent(): Promise<ActionResult> {
  const { supabase, userId } = await session();
  return finish(await supabase.from("assistant_settings").update({ consented_at: null, read_modules: [], change_modules: [], web_search: false }).eq("user_id", userId), SAVE_ERROR);
}
