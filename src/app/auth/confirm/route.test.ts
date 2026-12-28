import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { GET } from "./route";

// Only a path: in a container the request carries the server's own address, not the one the browser uses
const target = (query: string) => GET(new NextRequest(`http://0.0.0.0:3000/auth/confirm${query}`)).headers.get("location");

// The route has no Supabase client: opening the link must not use up the token
describe("GET /auth/confirm", () => {
  it.each(["signup", "email", "recovery", "email_change"])("%s leads to the screen with the button", (type) => {
    expect(target(`?token_hash=a%26b&type=${type}`)).toBe(`/potwierdz?token_hash=a%26b&type=${type}`);
  });

  it("a missing token or an unknown type leads to \"Link wygasł\"", () => {
    expect(target("?type=signup")).toBe("/link-wygasl?type=signup");
    expect(target("?type=recovery")).toBe("/link-wygasl?type=recovery");
    expect(target("?token_hash=abc&type=https://zlosliwy.pl")).toBe("/link-wygasl?type=signup");
  });
});
