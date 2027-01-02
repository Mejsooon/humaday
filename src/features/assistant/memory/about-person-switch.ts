import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { accountSwitch } from "@/features/mcp/switch";
import type { Database } from "@/types/database";

// Questions about the person (what is hard, dreams, what matters) and giving the answers to an AI. Off until a lawyer
// answers the questions in spec 2027-01-02. ABOUT_PERSON_ENABLED has the format of MCP_ENABLED.
export const { isFor: isAboutPersonFor } = accountSwitch(() => process.env.ABOUT_PERSON_ENABLED);

// A connection whose consent opens it
type Hearer = { userId?: string; aboutPerson?: boolean };
export const hearsAboutPerson = ({ userId, aboutPerson }: Hearer): boolean => aboutPerson === true && userId !== undefined && isAboutPersonFor(userId);

// Also the person's own switch of the memory, as it is now
export async function isMemoryOpen(supabase: SupabaseClient<Database>, hearer: Required<Hearer>): Promise<boolean> {
  if (!hearsAboutPerson(hearer)) return false;
  const { data, error } = await supabase.from("assistant_settings").select("memory_on").eq("user_id", hearer.userId).maybeSingle();
  if (error) throw new Error(`Assistant settings: ${error.code}`);
  return data?.memory_on !== false;
}
