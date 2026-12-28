import { createServerClient } from "@supabase/ssr";
import { beforeEach, expect, it, vi } from "vitest";

import { cookieFetch } from "./cookie-fetch";

const network = vi.fn(async () => Response.json({ id: "u1", aud: "authenticated" }));
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

// The real library with a session cookie, as the proxy and the pages use it
function clientWith(claims: object) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${encode({ alg: "ES256" })}.${encode({ sub: "u1", exp: expires, ...claims })}.${encode("signature")}`;
  const session = { access_token: token, refresh_token: "r", expires_at: expires, expires_in: 3600, token_type: "bearer", user: { id: "u1" } };
  return createServerClient("http://localhost:54321", "key", {
    global: { fetch: cookieFetch },
    cookies: { getAll: () => [{ name: "sb-localhost-auth-token", value: `base64-${encode(session)}` }], setAll: () => {} },
  });
}

beforeEach(() => {
  network.mockClear();
  vi.stubGlobal("fetch", network);
});

it("the person's own session works", async () => {
  expect((await clientWith({}).auth.getUser()).data.user?.id).toBe("u1");
});

it("the token of a connected app in the cookie is an ended session and never reaches Supabase", async () => {
  const supabase = clientWith({ client_id: "c1" });
  expect((await supabase.from("blocks").select()).error).not.toBeNull();
  const { data, error } = await supabase.auth.getUser();
  expect(data.user).toBeNull();
  expect(error?.name).toBe("AuthSessionMissingError");
  expect(network).not.toHaveBeenCalled();
});
