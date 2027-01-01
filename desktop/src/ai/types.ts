// The same types are in src/lib/desktop.ts
export type AiKey = "chatgpt" | "claude" | "gemini";
export type AiTrouble = "missing" | "signed-out" | "limit" | "offline" | "failed";
export type AiState = AiTrouble | "ready";
export type AiTurn = { role: "user" | "assistant"; text: string };
// Given by the page with its content, never with a path. data: base64, or the text itself when it is text/plain
export type AiFile = { name: string; type: "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "application/pdf" | "text/plain"; data: string };
export type AiQuestion = { ai: AiKey; messageId: string; text: string; history: AiTurn[]; files?: AiFile[] };
// text: what was written before the end
export type AiEnd = { ok: true; text: string } | { ok: false; reason: AiTrouble | "stopped"; text: string };
// step: the AI uses a tool of ours; module: which one it reads
export type AiEvent = { messageId: string } & ({ t: "delta" | "replace"; text: string } | { t: "step"; tool: string; module?: string });
export type AiBridge = {
  // Asks a short question too, because an expired sign-in still looks like a valid one
  check(ai: AiKey): Promise<AiState>;
  // Opens the browser, waits for the person and checks. Called again it starts over
  signIn(ai: AiKey): Promise<AiState>;
  // One at a time. Everything the AI reads and changes goes through the server of the app
  ask(question: AiQuestion): Promise<AiEnd>;
  // Takes files with a question. Missing in 0.8.0, which would leave them out without a word
  files?: true;
  stop(): Promise<void>;
  onEvent(listener: (event: AiEvent) => void): () => void;
};
