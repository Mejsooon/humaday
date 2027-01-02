import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isAboutPersonFor } from "@/features/assistant/memory/about-person-switch";
import { loadMemories } from "@/features/assistant/memory/memory-store";
import { toneOf } from "@/features/assistant/memory/tones";
import { loadTripProfile } from "@/features/travel/load-travel";
import type { Database } from "@/types/database";
import type { AboutSettings } from "./assistant-about";

// memory: null while the switch is off. Throws on a read error.
export async function loadAbout(supabase: SupabaseClient<Database>, userId: string): Promise<AboutSettings> {
  const [settings, memories, readers, { timezone, today }] = await Promise.all([
    supabase.from("assistant_settings").select("tone, memory_on").eq("user_id", userId).maybeSingle(),
    isAboutPersonFor(userId) ? loadMemories(supabase, userId) : null,
    supabase.from("mcp_connections").select("client_name").eq("user_id", userId).is("ended_at", null).eq("about_person", true).order("created_at"),
    loadTripProfile(supabase, userId),
  ]);
  const error = settings.error ?? readers.error;
  if (error) throw new Error(`Assistant settings: ${error.code}`);
  return {
    tone: toneOf(settings.data),
    memory: memories && { items: memories, isUsed: settings.data?.memory_on !== false, readers: readers.data!.map((row) => row.client_name) },
    clock: { timezone, today },
  };
}
