import { after } from "next/server";

import { loadAccess } from "@/features/assistant/access";
import { loadUsage } from "@/features/assistant/load-conversations";
import { openConversationOf } from "@/features/assistant/nudges/start-nudge";
import { createClient } from "@/lib/supabase/server";

const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// One conversation and the usage counter, for switching without a new page and for waiting on a pending answer
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return reply({ code: "session" }, 401);
  try {
    const { id } = await params;
    const [access, conversation, usage] = await Promise.all([loadAccess(supabase, user.id), openConversationOf(supabase, user.id, id, after), loadUsage(supabase)]);
    return access.enabled && conversation ? reply({ conversation, usage }) : reply({ code: "missing" }, 404);
  } catch {
    console.error("Assistant conversation not read");
    return reply({ code: "server" }, 500);
  }
}
