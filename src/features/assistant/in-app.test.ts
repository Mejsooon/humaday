import { afterEach, expect, it, vi } from "vitest";

import { POST as ask } from "@/app/api/rozmowy/route";
import { POST as voice } from "@/app/api/rozmowy/glosowka/route";
import { POST as card } from "@/app/api/rozmowy/powrot/route";
import { isWebWithoutAssistant } from "./in-app";

const session = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: session }));

afterEach(() => void vi.unstubAllEnvs());

const request = (headers: Record<string, string> = {}) => new Request("https://humaday.test/api/rozmowy", { method: "POST", headers });

it("the web cannot start a paid request when the assistant is off", async () => {
  vi.stubEnv("ASSISTANT_IN_APP", "");
  for (const post of [ask, voice, card]) expect((await post(request())).status).toBe(404);
  expect(session).not.toHaveBeenCalled();
});

it("the phone, which sends a token, still can", () => {
  vi.stubEnv("ASSISTANT_IN_APP", "");
  expect(isWebWithoutAssistant(request({ authorization: "Bearer abc" }))).toBe(false);
  vi.stubEnv("ASSISTANT_IN_APP", "1");
  expect(isWebWithoutAssistant(request())).toBe(false);
});
