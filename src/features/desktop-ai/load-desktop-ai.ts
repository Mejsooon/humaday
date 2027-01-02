import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { IsoDate } from "@/components/controls/calendar-math";
import type { ChatConversation } from "@/features/assistant/chat-core";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import { isAboutPersonFor } from "@/features/assistant/memory/about-person-switch";
import { loadConversation, loadConversations, type ConversationSummary } from "@/features/assistant/load-conversations";
import { changeableModules, type ChangeModule, type ReadModule } from "@/features/assistant/sources";
import { connectModules, healthForApp, type ConnectModule } from "@/features/mcp/consent";
import { sinceText } from "@/features/mcp/load-connections";
import { loadTripProfile } from "@/features/travel/load-travel";
import type { Database } from "@/types/database";
import { firstName, openProgram } from "./connection";
import { PROGRAM_CLIENT_ID } from "./consent";
import { loadGreeting, type Greeting } from "./load-greeting";
import { isDesktopAiFor } from "./switch";

type Db = SupabaseClient<Database>;

type Connection = { read_modules: string[]; change_modules: string[]; created_at: string };
type Profile = { modules: string[]; health_consent: boolean | null; health_consent_at: string | null };
// What the connection opens now
export function openModules(connection: Connection | null, profile: Profile): ConnectModule[] {
  if (!connection) return [];
  return connectModules({ modules: profile.modules, health_consent: healthForApp(profile, connection.created_at) }).filter(({ key, closed }) => !closed && connection.read_modules.includes(key));
}

// What Settings show in the desktop app. health: the open modules with health data, which the person has agreed to.
export type ProgramAccess = { id: string; since: string; read: ReadModule[]; change: ChangeModule[]; health: ReadModule[]; about: boolean };
export type ProgramSettings = { modules: ConnectModule[]; asksAbout: boolean; access: ProgramAccess | null };

// A change of the modules ends the connection and opens the next one in the same request
const SAME_MS = 60_000;

// Throws on a read error
export async function loadProgramSettings(supabase: Db, userId: string, clock: { timezone: string; today: IsoDate }): Promise<ProgramSettings> {
  const [row, profile, ended] = await Promise.all([
    openProgram(supabase, userId),
    supabase.from("profiles").select("modules, health_consent, health_consent_at").eq("user_id", userId).maybeSingle(),
    supabase.from("mcp_connections").select("created_at, ended_at").eq("user_id", userId).eq("client_id", PROGRAM_CLIENT_ID).not("ended_at", "is", null).order("created_at", { ascending: false }),
  ]);
  if (row.error || !profile.data || !ended.data) throw new Error(`Desktop AI settings: ${(row.error ?? profile.error ?? ended.error)?.code}`);
  const modules = connectModules(profile.data);
  const asksAbout = isAboutPersonFor(userId);
  if (!row.data) return { modules, asksAbout, access: null };
  let since = row.data.created_at;
  for (const before of ended.data) {
    if (Math.abs(Date.parse(since) - Date.parse(before.ended_at!)) > SAME_MS) break;
    since = before.created_at;
  }
  const open = openModules(row.data, profile.data);
  const read = open.map(({ key }) => key);
  const change = changeableModules(read).filter((key) => row.data!.change_modules.includes(key));
  return { modules, asksAbout, access: { id: row.data.id, since: sinceText(since, clock), read, change, health: open.filter(({ health }) => health).map(({ key }) => key), about: row.data.about_person } };
}

export type DesktopAi = {
  // There is an open "Program" connection with the current version of the consent
  connected: boolean;
  isAdult: boolean;
  // What the first conversation starts with
  greeting: Greeting;
  // Of the open connection, what is open on the account now
  read: ReadModule[];
  change: ChangeModule[];
  modules: ReturnType<typeof connectModules>;
  // Whether "O Tobie" is asked about, and the answer of the open connection
  asksAbout: boolean;
  about: boolean;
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
  const read = openModules(connection, profile.data).map(({ key }) => key);
  const greeting = await loadGreeting(supabase, { userId, aboutPerson: connection?.about_person ?? false }, firstName(profile.data.display_name));
  return {
    connected: connection !== null,
    isAdult: profile.data.adult_confirmed_at !== null,
    greeting,
    read,
    change: changeableModules(read).filter((key) => connection?.change_modules.includes(key)),
    modules: connectModules(profile.data),
    asksAbout: isAboutPersonFor(userId),
    about: connection?.about_person ?? false,
    conversations,
    clock: { timezone, today, weekStart, clock },
  };
}

// null also for a conversation of the old assistant: it can hold data that this consent does not open
export async function loadProgramConversation(supabase: Db, userId: string, id: string): Promise<ChatConversation | null> {
  return isDesktopAiFor(userId) ? loadConversation(supabase, userId, id, { by: "program" }) : null;
}

// What "Zapytaj AI" needs to know. Throws on a read error
export async function loadAskProgram(supabase: Db, userId: string): Promise<{ connected: boolean; clock: ChatClock }> {
  const [row, { timezone, today, weekStart, clock }] = await Promise.all([openProgram(supabase, userId), loadTripProfile(supabase, userId)]);
  if (row.error) throw new Error(`Ask in the program: ${row.error.code}`);
  return { connected: row.data !== null, clock: { timezone, today, weekStart, clock } };
}
