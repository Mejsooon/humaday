import "server-only";

import { siteOrigin } from "@/features/auth/account";
import { isMcpOn } from "./switch";

export const MCP_PATH = "/api/mcp";
export const authServer = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;

// The address of the app when MCP is on here, or null. The old address of the app does not get it.
export async function mcpOrigin(request: Pick<Request, "headers">): Promise<string | null> {
  if (!isMcpOn() || !process.env.MCP_SECRET) return null;
  const origin = await siteOrigin();
  return request.headers.get("host") === new URL(origin).host ? origin : null;
}
