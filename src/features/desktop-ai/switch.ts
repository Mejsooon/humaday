import "server-only";

import { accountSwitch } from "@/features/mcp/switch";

// The conversation with the person's own AI in the desktop app. DESKTOP_AI_ENABLED has the format of MCP_ENABLED.
const { isOn, isFor } = accountSwitch(() => process.env.DESKTOP_AI_ENABLED);
export const isDesktopAiOn = isOn;
export const isDesktopAiFor = (userId: string): boolean => isFor(userId);
