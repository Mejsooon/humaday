import "server-only";

import { isMock } from "./mock-model";

// Without the key of the gateway nobody can answer
export const isAssistantOn = () => Boolean(process.env.AI_GATEWAY_API_KEY) || isMock();
