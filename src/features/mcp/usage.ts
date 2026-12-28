import "server-only";

import { z } from "zod";

import { secretClient } from "@/features/assistant/requests";

const usageSchema = z.union([z.object({ ok: z.literal(true), day: z.string() }), z.object({ ok: z.literal(false), reason: z.enum(["closed", "day", "month"]) })]);

// userId always comes from a verified token (connection.ts)
async function take(userId: string, kind: "read" | "change") {
  const { data, error } = await secretClient().rpc("use_mcp", { p_user: userId, p_kind: kind });
  if (error) throw new Error(`MCP usage: ${error.code}`);
  return usageSchema.parse(data);
}
export const takeRead = async (userId: string): Promise<boolean> => (await take(userId, "read")).ok;
export const takeChange = (userId: string) => take(userId, "change");

// Of a request that has changed nothing. day: from takeChange
export async function returnChange(userId: string, day: string): Promise<void> {
  const { error } = await secretClient().rpc("return_mcp_change", { p_user: userId, p_day: day });
  if (error) console.error("MCP change not returned", error.code);
}
