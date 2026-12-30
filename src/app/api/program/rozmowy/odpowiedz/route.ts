import { readBody, refuse, reply, withProgram } from "@/features/desktop-ai/connection";
import { finishAnswer } from "@/features/desktop-ai/conversation";
import { answerBody } from "@/features/desktop-ai/protocol";

export async function POST(request: Request): Promise<Response> {
  return withProgram(request, async ({ connection }) => {
    const body = await readBody(request, 1_000_000);
    if (body instanceof Response) return body;
    const parsed = answerBody.safeParse(body.json);
    if (!parsed.success) return refuse(400, "invalid");
    const saved = await finishAnswer(connection, parsed.data);
    return saved ? reply(saved) : refuse(404, "missing");
  });
}
