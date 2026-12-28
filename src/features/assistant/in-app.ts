import { bearerToken } from "@/lib/auth/bearer";

// The assistant left the web on 2026-12-28: people ask in Claude through MCP. Its code stays, because MCP and the phone
// use it. "1" brings its screens back; the e2e tests of that code do it.
export const isAssistantInApp = () => process.env.ASSISTANT_IN_APP === "1";

// For the routes that cost money: a tab opened before the change still calls them. The phone sends a token.
export const isWebWithoutAssistant = (request: Request) => !isAssistantInApp() && bearerToken(request.headers.get("authorization")) === null;
