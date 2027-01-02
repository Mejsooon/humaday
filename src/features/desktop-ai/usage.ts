import "server-only";

import { z } from "zod";

import { secretClient } from "@/features/assistant/requests";
import type { ProgramRules } from "@/features/mcp/program-rules";

const usageSchema = z.union([z.object({ ok: z.literal(true), day: z.string() }), z.object({ ok: z.literal(false), reason: z.enum(["closed", "ended", "day"]) })]);

// The database checks that this consent is still open, whose the answer is, whether it is still being written and the
// limits, all in one go. The connection always comes from a checked session (connection.ts).
export function rulesFor({ id: connectionId, userId }: { id: string; userId: string }, { conversationId, messageId }: { conversationId: string; messageId: string }): ProgramRules {
  const answer = { p_user: userId, p_message: messageId };
  return {
    conversationId,
    messageId,
    take: async (kind) => {
      const { data, error } = await secretClient().rpc("use_desktop_ai", { ...answer, p_connection: connectionId, p_kind: kind });
      if (error) throw new Error(`Desktop AI usage: ${error.code}`);
      return usageSchema.parse(data);
    },
    returnChange: async (day) => {
      const { error } = await secretClient().rpc("return_desktop_change", { p_user: userId, p_day: day });
      if (error) console.error("Desktop AI change not returned", error.code);
    },
    note: async (sources, counts = []) => {
      const known = new Map<string, string>(counts);
      for (const source of new Set(sources)) {
        const { data, error } = await secretClient().rpc("note_desktop_read", { ...answer, p_source: source, p_count: known.get(source) ?? null });
        if (error) throw new Error(`Desktop AI read not noted: ${error.code}`);
        if (data !== true) return false;
      }
      return true;
    },
  };
}
