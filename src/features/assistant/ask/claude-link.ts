import { APP_NAME } from "@/lib/brand";
import type { AskAbout } from "../store-question";
import { SOURCES } from "../sources";

// The whole question goes in the address
export const MAX_CLAUDE_CHARS = 1000;

// The name and the number are what the tools of MCP find the thing by. The details of the place stay here.
export const claudeText = (question: string, { module, label, ref }: AskAbout) =>
  `${question.trim()}\n\nChodzi o „${label}” w ${APP_NAME}, moduł ${SOURCES[module].short}${ref ? `, numer ${ref}` : ""}.`;

// Opens a new chat with the text in the field; the person sends it. Works in the browser also without the program Claude.
// toWellFormed: a name cut in the middle of an emoji would throw here
export const claudeHref = (text: string) => `https://claude.ai/new?q=${encodeURIComponent(text.toWellFormed())}`;
