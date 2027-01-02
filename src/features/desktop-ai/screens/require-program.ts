import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { isAiApp } from "@/lib/user-agent";
import { isDesktopAiFor } from "../switch";

// The person's own AI may be used: in the program, and only on the accounts of the switch
export const hasProgramAi = async (userId: string) => isDesktopAiFor(userId) && isAiApp((await headers()).get("user-agent"));

// The signed-in person whose own AI may be used here. Everyone else goes to "Dziś", also in a browser.
export async function requireProgram() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  if (!(await hasProgramAi(user.id))) redirect("/dzis");
  return { supabase, user };
}
