import { createMcpHandler } from "mcp-handler";

import { idSchema } from "@/features/calendar/schemas";
import { refuse, withProgram } from "@/features/desktop-ai/connection";
import { findAnswer } from "@/features/desktop-ai/conversation";
import { MESSAGE_HEADER } from "@/features/desktop-ai/protocol";
import { rulesFor } from "@/features/desktop-ai/usage";
import { addTools, instructionsFor } from "@/features/mcp/server";
import { APP_NAME } from "@/lib/brand";

// A change of twenty things carries on when the program stops waiting
export const maxDuration = 170;

// The tools of the AI that runs on the computer of the person. The desktop app passes its calls on with the session of
// the window and with the id of the answer that is being written.
export async function POST(request: Request): Promise<Response> {
  return withProgram(request, async ({ connection }) => {
    const messageId = request.headers.get(MESSAGE_HEADER);
    if (!idSchema.safeParse(messageId).success) return refuse(400, "invalid");
    const answer = await findAnswer(connection, messageId!);
    if (!answer) return refuse(404, "missing");
    const rules = rulesFor(connection.userId, { ...answer, messageId: messageId! });
    const response = await createMcpHandler((server) => addTools(server, connection, rules), {
      serverInfo: { name: APP_NAME, version: "1.0.0" },
      instructions: instructionsFor(connection, true),
      maxSubscriptions: 0,
      telemetry: false,
    })(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  });
}
