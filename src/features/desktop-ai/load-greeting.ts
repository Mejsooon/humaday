import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isMemoryOpen } from "@/features/assistant/memory/about-person-switch";
import { loadMemories } from "@/features/assistant/memory/memory-store";
import type { Database } from "@/types/database";
import { greetingFor, type Greeting } from "./greeting";

export type { Greeting };

// What the person said at the start is in it only while this AI may hear it. Throws on a read error.
export async function loadGreeting(supabase: SupabaseClient<Database>, person: { userId: string; aboutPerson: boolean }, name: string | null): Promise<Greeting> {
  if (!(await isMemoryOpen(supabase, person))) return greetingFor(name);
  const said = (await loadMemories(supabase, person.userId)).filter(({ origin }) => origin === "onboarding");
  // A goal with an area belongs to a module, which can be closed
  return greetingFor(name, { hard: said.find(({ kind }) => kind === "difficulty")?.text, dream: said.find(({ kind, area }) => kind === "goal" && !area)?.text });
}
