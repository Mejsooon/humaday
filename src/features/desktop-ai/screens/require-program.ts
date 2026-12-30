import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { isAiApp } from "@/lib/user-agent";
import { isDesktopAiFor } from "../switch";

// The signed-in person whose own AI may be used here. Everyone else goes to "Dziś", also in a browser.
export async function requireProgram() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  if (!isDesktopAiFor(user.id) || !isAiApp((await headers()).get("user-agent"))) redirect("/dzis");
  return { supabase, user };
}
