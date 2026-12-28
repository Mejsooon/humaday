import { expect, it } from "vitest";

import { bearerToken, isAppToken } from "./bearer";

it.each([
  ["Bearer abc.def", "abc.def"],
  ["bearer abc", "abc"],
  [null, null],
  ["", null],
  ["Bearer ", null],
  ["Basic abc", null],
  ["Bearer a b", null],
])("reads the token from %j", (header, token) => {
  expect(bearerToken(header)).toBe(token);
});

const jwt = (claims: unknown) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

it.each([
  [jwt({ sub: "u1", client_id: "c1" }), true],
  [jwt({ sub: "u1", client_id: "" }), true],
  [jwt({ sub: "u1" }), false],
  [jwt(null), false],
  ["token", false],
  ["h.%%%.s", false],
])("recognizes the token of a connected app: %s", (token, isApp) => {
  expect(isAppToken(token)).toBe(isApp);
});
