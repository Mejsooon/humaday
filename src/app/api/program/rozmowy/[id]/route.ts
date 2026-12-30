import { refuse, reply, withProgram } from "@/features/desktop-ai/connection";
import { loadProgramConversation } from "@/features/desktop-ai/load-desktop-ai";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return withProgram(request, async ({ connection: { supabase, userId } }) => {
    const conversation = await loadProgramConversation(supabase, userId, id);
    return conversation ? reply(conversation) : refuse(404, "missing");
  });
}
