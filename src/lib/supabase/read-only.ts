// A client for an app that may only read (MCP). Loaders set modules up and add missing renewals on the way; with this
// client they skip it (isReadOnly), and whatever they forget to skip never leaves here.
const clients = new WeakSet<object>();
export const isReadOnly = (supabase: object) => clients.has(supabase);
export function markReadOnly<T extends object>(supabase: T): T {
  clients.add(supabase);
  return supabase;
}

// Functions of the database that only read (stable)
const READING_FUNCTIONS = ["money_balances", "money_months", "money_account_use"];

export const readOnlyFetch: typeof fetch = async (input, init) => {
  const method = init?.method?.toUpperCase() ?? "GET";
  const { pathname } = new URL(String(input));
  if (method !== "GET" && method !== "HEAD" && !(method === "POST" && READING_FUNCTIONS.some((name) => pathname === `/rest/v1/rpc/${name}`)))
    return Response.json({ code: "read_only", message: `Read-only client: ${method} ${pathname}` }, { status: 403 });
  return fetch(input, init);
};
