import { describe, expect, it } from "vitest";

import { fakeTable } from "@/test-utils/fake-supabase";
import { loadAssistantEnabled, loadPlan } from "./load-plan";

describe("loadPlan and loadAssistantEnabled", () => {
  const client = (single: unknown, error: unknown = null) => ({ from: () => fakeTable({ single, error }) }) as never;

  it("reads both plans and treats anything else as unknown", async () => {
    for (const plan of ["free", "pro"]) expect(await loadPlan(client({ plan }), "u1")).toBe(plan);
    expect(await loadPlan(client({ plan: "ultra" }), "u1")).toBeUndefined();
  });

  it("assistant is off on a missing column or an error", async () => {
    expect(await loadAssistantEnabled(client({ assistant_enabled: true }), "u1")).toBe(true);
    expect(await loadAssistantEnabled(client({ assistant_enabled: false }), "u1")).toBe(false);
    expect(await loadAssistantEnabled(client(null, { message: 'column "assistant_enabled" does not exist' }), "u1")).toBe(false);
  });
});
