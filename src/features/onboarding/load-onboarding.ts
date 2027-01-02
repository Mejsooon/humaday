import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isAboutPersonFor } from "@/features/assistant/memory/about-person-switch";
import { todayIso } from "@/components/controls/calendar-math";
import { safeTimezone } from "@/lib/time/timezones";
import type { Database } from "@/types/database";
import { loadDraft } from "./load-draft";
import { HEALTH_GOALS, resumeStep } from "./model";

// Where the account stopped
export async function loadOnboarding(supabase: SupabaseClient<Database>, profile: Database["public"]["Tables"]["profiles"]["Row"]) {
  const hasHealth = profile.health_consent !== false;
  const goals = (profile.goals ?? []).filter((g) => hasHealth || !(HEALTH_GOALS as string[]).includes(g));
  const asksAbout = isAboutPersonFor(profile.user_id);
  const timeZone = safeTimezone(profile.timezone);
  const today = todayIso(timeZone);
  // The planned day comes from the saved blocks, not from the time of the refresh: a plan made at 19:30 does not
  // disappear after 20:00
  const { data: blocks } = await supabase
    .from("blocks")
    .select("id, title, start_local, duration_min, categories(name)")
    .eq("user_id", profile.user_id)
    .gte("start_local", `${today}T00:00:00`)
    .order("start_local");
  return {
    hasHealth,
    asksAbout,
    // Steps the user has not saved yet cannot be skipped
    reached: resumeStep(profile.onboarding_step, goals, asksAbout),
    timeZone,
    today,
    savedDay: blocks?.[0]?.start_local.slice(0, 10) ?? null,
    draft: loadDraft({ ...profile, goals }, blocks ?? []),
  };
}
