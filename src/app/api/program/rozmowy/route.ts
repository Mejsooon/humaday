import { loadConversations } from "@/features/assistant/load-conversations";
import { readBody, refuse, reply, withProgram } from "@/features/desktop-ai/connection";
import { startQuestion } from "@/features/desktop-ai/conversation";
import { questionBody } from "@/features/desktop-ai/protocol";

export async function GET(request: Request): Promise<Response> {
  return withProgram(request, async ({ connection: { supabase, userId } }) => reply(await loadConversations(supabase, userId, "program")));
}

export async function POST(request: Request): Promise<Response> {
  return withProgram(request, async ({ connection, account }) => {
    const body = await readBody(request, 32_000);
    if (body instanceof Response) return body;
    const parsed = questionBody.safeParse(body.json);
    if (!parsed.success) return parsed.error.issues.some(({ code, path }) => code === "too_big" && path[0] === "text") ? refuse(413, "too-long") : refuse(400, "invalid");
    const started = await startQuestion(connection, account.name, parsed.data);
    return started ? reply(started) : refuse(404, "missing");
  });
}
