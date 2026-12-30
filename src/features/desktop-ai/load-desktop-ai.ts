import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { ChatConversation } from "@/features/assistant/chat-core";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { loadConversation, loadConversations, type ConversationSummary } from "@/features/assistant/load-conversations";
import { changeableModules, type ChangeModule, type ReadModule } from "@/features/assistant/sources";
import { connectModules, healthForApp } from "@/features/mcp/consent";
import { loadTripProfile } from "@/features/travel/load-travel";
import type { Database } from "@/types/database";
import { firstName, openProgram } from "./connection";
import { isDesktopAiFor } from "./switch";

type Db = SupabaseClient<Database>;

export type DesktopAi = {
  // There is an open "Program" connection with the current version of the consent
  connected: boolean;
  isAdult: boolean;
  // The first name, for the greeting
  name: string | null;
  // Of the open connection, what is open on the account now
  read: ReadModule[];
  change: ChangeModule[];
  healthConsent: boolean;
  modules: ReturnType<typeof connectModules>;
  // Only those with the person's own AI, the newest first
  conversations: ConversationSummary[];
  clock: ChatClock;
};

// null = switched off for the account. Throws on a read error.
export async function loadDesktopAi(supabase: Db, userId: string): Promise<DesktopAi | null> {
  if (!isDesktopAiFor(userId)) return null;
  const [row, profile, conversations, { timezone, today, weekStart, clock }] = await Promise.all([
    openProgram(supabase, userId),
    supabase.from("profiles").select("display_name, modules, health_consent, health_consent_at, adult_confirmed_at").eq("user_id", userId).maybeSingle(),
    loadConversations(supabase, userId, "program"),
    loadTripProfile(supabase, userId),
  ]);
  if (row.error || !profile.data) throw new Error(`Desktop AI: ${(row.error ?? profile.error)?.code}`);
  const connection = row.data;
  const open = connection ? connectModules({ modules: profile.data.modules, health_consent: healthForApp(profile.data, connection.created_at) }).filter(({ key, closed }) => !closed && connection.read_modules.includes(key)) : [];
  const read = open.map(({ key }) => key);
  return {
    connected: connection !== null,
    isAdult: profile.data.adult_confirmed_at !== null,
    name: firstName(profile.data.display_name),
    read,
    change: changeableModules(read).filter((key) => connection?.change_modules.includes(key)),
    healthConsent: open.some(({ health }) => health),
    modules: connectModules(profile.data),
    conversations,
    clock: { timezone, today, weekStart, clock },
  };
}

// null also for a conversation of the old assistant: it can hold data that this consent does not open
export async function loadProgramConversation(supabase: Db, userId: string, id: string): Promise<ChatConversation | null> {
  return isDesktopAiFor(userId) ? loadConversation(supabase, userId, id, { by: "program" }) : null;
}
