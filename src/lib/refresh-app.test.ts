import { expect, it, vi } from "vitest";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => ({ refresh }));

import { refreshApp } from "./refresh-app";

it("a save made in a route for a connected app does not fail because there is no screen to refresh", () => {
  refresh.mockImplementation(() => {
    throw new Error("refresh can only be called from within a Server Action.");
  });
  expect(() => refreshApp()).not.toThrow();
  expect(refresh).toHaveBeenCalledOnce();
});
