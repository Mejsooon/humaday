import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { mcpOrigin } from "@/features/mcp/config";
import { readConnection, type Connection } from "@/features/mcp/connection";
import { addTools, instructionsFor } from "@/features/mcp/server";
import { APP_NAME } from "@/lib/brand";

// A change of twenty things carries on when the app stops waiting
export const maxDuration = 170;

async function serve(request: Request): Promise<Response> {
  const origin = await mcpOrigin(request);
  if (!origin) return new Response(null, { status: 404 });
  let connection: Connection | null;
  try {
    connection = await readConnection(request);
  } catch (error) {
    console.error("MCP connection not checked", (error as Error)?.name);
    return new Response(null, { status: 503, headers: { "Retry-After": "30" } });
  }
  const handler = createMcpHandler((server) => addTools(server, connection!), {
    serverInfo: { name: APP_NAME, version: "1.0.0" },
    // Without a connection the handler does not run
    instructions: connection ? instructionsFor(connection) : undefined,
    maxSubscriptions: 0,
    telemetry: false,
  });
  // Without a connection it answers 401 with the address of the metadata, and the handler does not run
  const response = await withMcpAuth(handler, () => connection?.auth, { required: true, resourceUrl: origin })(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

// All of them, so that with the switch off none gives the address away
export { serve as DELETE, serve as GET, serve as OPTIONS, serve as PATCH, serve as POST, serve as PUT };
