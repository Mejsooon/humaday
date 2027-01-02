"use server";

import { unstable_rethrow } from "next/navigation";

import type { ChangeModule, ReadModule } from "@/features/assistant/sources";
import { isAboutPersonFor } from "@/features/assistant/memory/about-person-switch";
import { connectModules, pickModules } from "@/features/mcp/consent";
import type { ActionResult } from "@/lib/action-result";
import { refreshApp } from "@/lib/refresh-app";
import { createClient } from "@/lib/supabase/server";
import { openProgram } from "./connection";
import { PROGRAM_CLIENT_ID, PROGRAM_CONSENT_VERSION, PROGRAM_NAME } from "./consent";
import { openModules } from "./load-desktop-ai";
import { isDesktopAiFor } from "./switch";

const FAILED = { ok: false, message: "Nie udało się połączyć. Spróbuj ponownie." } as const;
const LIST_CHANGED = { ok: false, message: "Lista modułów się zmieniła. Odśwież stronę i zaznacz je jeszcze raz." } as const;
const NOT_ADULT = { ok: false, message: "Potwierdź, że masz ukończone 18 lat." } as const;
const NOT_SAVED = { ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." } as const;
const NOT_CONNECTED = { ok: false, message: "AI nie jest już połączone. Odśwież stronę." } as const;
const ENDED = { ok: false, message: "Nie udało się połączyć, a poprzednia zgoda została zakończona. Spróbuj ponownie." } as const;

// Ends the consent before and saves the next one, so the history keeps both. only: the connection it may replace
async function grant(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, picked: NonNullable<ReturnType<typeof pickModules>>, about: boolean, only?: string): Promise<ActionResult> {
  const open = supabase.from("mcp_connections").update({ ended_at: new Date().toISOString() }).eq("client_id", PROGRAM_CLIENT_ID).eq("user_id", userId).is("ended_at", null);
  const before = await (only ? open.eq("id", only) : open).select("id");
  if (before.error) return FAILED;
  // Changed or ended in another window since it was read
  if (only && before.data.length === 0) return LIST_CHANGED;
  const added = await supabase
    .from("mcp_connections")
    .insert({ client_id: PROGRAM_CLIENT_ID, client_name: PROGRAM_NAME, read_modules: picked.read, change_modules: picked.change, consent_version: PROGRAM_CONSENT_VERSION, about_person: about })
    .select("id")
    .single();
  if (added.error) return before.data.length > 0 ? ENDED : FAILED;

  // The AI only reads until a change is planned, so the starting categories have to exist before the first dictated expense
  if (picked.read.includes("money")) {
    const { error } = await supabase.rpc("ensure_money", { p_month: `${new Date().toISOString().slice(0, 7)}-01` });
    if (error) console.error("Starting money categories not created", error.code);
  }
  return { ok: true, id: added.data.id };
}

// The consent to the conversation with the person's own AI in the desktop app. A new one ends the one before.
export async function connectProgram(input: { read: ReadModule[]; change: ChangeModule[]; health: boolean; about?: boolean; adult: boolean }): Promise<ActionResult> {
  if (!input) return FAILED;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user || !isDesktopAiFor(user.id)) return FAILED;
    const profile = await supabase.from("profiles").select("modules, health_consent, adult_confirmed_at").eq("user_id", user.id).maybeSingle();
    if (!profile.data) return FAILED;
    const picked = pickModules(connectModules(profile.data), input);
    if (!picked) return LIST_CHANGED;
    if (!profile.data.adult_confirmed_at) {
      if (input.adult !== true) return NOT_ADULT;
      const adult = await supabase.from("profiles").update({ adult_confirmed_at: new Date().toISOString() }).eq("user_id", user.id).select("user_id");
      if (adult.error || adult.data.length === 0) return FAILED;
    }

    return await grant(supabase, user.id, picked, input.about === true && isAboutPersonFor(user.id));
  } catch (error) {
    // A closed account is sent to its own screen
    unstable_rethrow(error);
    console.error("Desktop AI connect", (error as Error)?.name);
    return FAILED;
  }
}

// Another choice of modules for an AI that is already connected. agreed: the modules with health data that the person
// has just agreed to in the dialog of Settings; those open until now need no new consent. from: the connection that the
// screen shows, so that an old screen does not open again what was withdrawn on another one.
export async function changeProgramAccess(input: { read: ReadModule[]; change: ChangeModule[]; agreed: ReadModule[]; about?: boolean; from: string }): Promise<ActionResult> {
  if (!input || !Array.isArray(input.read) || !Array.isArray(input.agreed)) return NOT_SAVED;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user || !isDesktopAiFor(user.id)) return NOT_SAVED;
    const [row, profile] = await Promise.all([openProgram(supabase, user.id), supabase.from("profiles").select("modules, health_consent, health_consent_at").eq("user_id", user.id).maybeSingle()]);
    if (row.error || !profile.data) return NOT_SAVED;
    // Whatever the result, the screen has to show what is open now, also after going back to it
    refreshApp();
    if (!row.data) return NOT_CONNECTED;
    if (row.data.id !== input.from) return LIST_CHANGED;
    const agreed = new Set<string>([...input.agreed, ...openModules(row.data, profile.data).flatMap(({ key, health }) => (health ? key : []))]);
    const modules = connectModules(profile.data);
    const health = modules.every((m) => !m.health || !input.read.includes(m.key) || agreed.has(m.key));
    const picked = pickModules(modules, { read: input.read, change: input.change, health });
    // A screen that did not show it changes nothing in what was agreed to
    const about = isAboutPersonFor(user.id) && typeof input.about === "boolean" ? input.about : row.data.about_person;
    return picked ? await grant(supabase, user.id, picked, about, row.data.id) : LIST_CHANGED;
  } catch (error) {
    unstable_rethrow(error);
    console.error("Desktop AI access", (error as Error)?.name);
    return NOT_SAVED;
  }
}
