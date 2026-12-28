// The phone app signs its requests with a Supabase token instead of cookies. null = the web, which uses cookies.
export function bearerToken(authorization: string | null): string | null {
  return authorization?.match(/^Bearer +(\S+)$/i)?.[1] ?? null;
}

// A token given to an app connected through MCP. It is a session of the user too, but only /api/mcp may take it.
// The signature is not checked, so this may only refuse.
export function isAppToken(token: string): boolean {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()).client_id != null;
  } catch {
    return false;
  }
}
