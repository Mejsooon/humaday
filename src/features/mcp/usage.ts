import "server-only";

import { z } from "zod";

import { secretClient } from "@/features/assistant/requests";

const usageSchema = z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: z.enum(["closed", "day", "month"]) })]);

// userId always comes from a verified token (connection.ts)
export async function takeRead(userId: string): Promise<boolean> {
  const { data, error } = await secretClient().rpc("use_mcp", { p_user: userId, p_kind: "read" });
  if (error) throw new Error(`MCP usage: ${error.code}`);
  return usageSchema.parse(data).ok;
}
