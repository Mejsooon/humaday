// The screen where a person lets an app in. Supabase sends the browser here ("Authorization Path" of its OAuth server).
export const CONNECT_PATH = "/polacz";
// Keeps the request while the person signs in
export const CONNECT_COOKIE = "connect-request";
// How long Supabase keeps a request
export const CONNECT_SECONDS = 600;

// It becomes a part of an address of Supabase, so nothing that could change the path
export const isRequestId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(value);
export const connectPath = (id: string) => `${CONNECT_PATH}?authorization_id=${id}`;

export const APPS = {
  Claude: { name: "Claude", company: "Anthropic", host: "claude.ai" },
  ChatGPT: { name: "ChatGPT", company: "OpenAI", host: "chatgpt.com" },
};
export type AppName = keyof typeof APPS;
export type App = { name: string; company: string; host: string };

// The apps let in, by where the browser goes back: anyone can register an app and call it "Claude"
export function appAt(address: string): App | null {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.username || url?.password) return null;
  if (url?.origin === "https://claude.ai" && url.pathname === "/api/mcp/auth_callback") return APPS.Claude;
  if (url?.origin === "https://chatgpt.com" && /^\/connector\/oauth\/[\w-]+$/.test(url.pathname)) return APPS.ChatGPT;
  return null;
}
