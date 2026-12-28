import { metadataCorsOptionsRequestHandler, protectedResourceHandler } from "mcp-handler";

import { authServer, MCP_PATH, mcpOrigin } from "@/features/mcp/config";

// Tells an app that wants to connect where the person signs in
export async function GET(request: Request): Promise<Response> {
  const origin = await mcpOrigin(request);
  if (!origin) return new Response(null, { status: 404 });
  return protectedResourceHandler({ authServerUrls: [authServer()], resourceUrl: `${origin}${MCP_PATH}` })(request);
}

const preflight = metadataCorsOptionsRequestHandler();
export const OPTIONS = async (request: Request) => ((await mcpOrigin(request)) ? preflight() : new Response(null, { status: 404 }));
