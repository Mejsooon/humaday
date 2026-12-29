import { describe, expect, it } from "vitest";

import { forwardRequest, redirectToHttps } from "./forward.mjs";

describe("redirectToHttps", () => {
  it("sends plain HTTP to the encrypted address", () => {
    const response = redirectToHttps(new Request("http://trial.example.com/logowanie?a=1"));
    expect([response?.status, response?.headers.get("location")]).toEqual([308, "https://trial.example.com/logowanie?a=1"]);
  });

  it("lets HTTPS through", () => {
    expect(redirectToHttps(new Request("https://trial.example.com/logowanie"))).toBeNull();
  });
});

describe("forwardRequest", () => {
  it("replaces trusted headers sent by a visitor", () => {
    const forwarded = forwardRequest(new Request("https://trial.example.com/logowanie?a=1", {
      headers: { "cf-connecting-ip": "203.0.113.7", "x-real-ip": "1.1.1.1", "x-forwarded-for": "1.1.1.1", "x-forwarded-host": "evil.example", "x-forwarded-proto": "http", "x-forwarded-port": "81", forwarded: "for=1.1.1.1" },
    }));
    expect(forwarded.url).toBe("http://trial.example.com/logowanie?a=1");
    expect(Object.fromEntries(forwarded.headers)).toEqual({
      "cf-connecting-ip": "203.0.113.7",
      "x-real-ip": "203.0.113.7",
      "x-forwarded-for": "203.0.113.7",
      "x-forwarded-host": "trial.example.com",
      "x-forwarded-proto": "https",
    });
  });

  it.each([
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::"],
    ["2001:db8:1:2::1", "2001:db8:1:2::"],
    ["2001:db8::1", "2001:db8:0:0::"],
  ])("counts %s as the network %s", (ip, network) => {
    expect(forwardRequest(new Request("https://trial.example.com/", { headers: { "cf-connecting-ip": ip } })).headers.get("x-real-ip")).toBe(network);
  });

  it("does not pass on a visitor's address when Cloudflare gives none", () => {
    expect(forwardRequest(new Request("https://trial.example.com/", { headers: { "x-real-ip": "1.1.1.1" } })).headers.has("x-real-ip")).toBe(false);
  });

  it("keeps the method, the body and other headers, and leaves redirects to the browser", async () => {
    const forwarded = forwardRequest(new Request("https://trial.example.com/", { method: "POST", body: "data", headers: { cookie: "a=1", authorization: "Bearer x" } }));
    expect([forwarded.method, forwarded.redirect, forwarded.headers.get("cookie"), forwarded.headers.get("authorization")]).toEqual(["POST", "manual", "a=1", "Bearer x"]);
    expect(await forwarded.text()).toBe("data");
  });
});
