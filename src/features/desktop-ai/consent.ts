// The conversation in the desktop app keeps its consent in mcp_connections, as if it were a connected app. The database
// knows the id too (use_desktop_ai).
export const PROGRAM_CLIENT_ID = "5f0d3c1e-8a47-4b6e-9d21-7c3be5a80f14";
export const PROGRAM_NAME = "Program";
// Grows when the text of the consent changes, or when the screen lets the AI see or do more than before. The person then
// chooses the data again. 2: the consent speaks of the ticked modules without naming them.
export const PROGRAM_CONSENT_VERSION = 2;
