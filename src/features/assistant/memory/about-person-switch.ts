import "server-only";

import { accountSwitch } from "@/features/mcp/switch";

// Questions about the person (what is hard, dreams, what matters) and giving the answers to an AI. Off until a lawyer
// answers the questions in spec 2027-01-02. ABOUT_PERSON_ENABLED has the format of MCP_ENABLED.
export const { isFor: isAboutPersonFor } = accountSwitch(() => process.env.ABOUT_PERSON_ENABLED);
