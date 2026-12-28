import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";

const loadReturnCard = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }) }));
vi.mock("@/features/today/load-today", () => ({ loadToday: async () => ({ profile: { displayName: "Ada" } }) }));
vi.mock("@/features/projects/load-calendar-projects", () => ({ loadCalendarProjects: async () => ({}) }));
vi.mock("@/features/today/load-return-card", () => ({ loadReturnCard }));
vi.mock("@/features/today/return-card", () => ({ ReturnCard: () => null }));
vi.mock("@/features/today/today-view", () => ({ TodayView: () => null }));

import TodayPage from "./page";

afterEach(() => void vi.unstubAllEnvs());

// The page wraps its data in Suspense; call the inner server component directly
async function returnCard() {
  const page = TodayPage({ searchParams: Promise.resolve({}) }) as ReactElement<{ children: ReactElement<object> }>;
  const inner = page.props.children;
  const view = await (inner.type as (props: object) => Promise<ReactElement<{ returnCard: unknown }>>)(inner.props);
  return view.props.returnCard;
}

it("the card of the assistant comes only when the assistant is in the app", async () => {
  loadReturnCard.mockResolvedValue({ today: "2026-12-28" });
  vi.stubEnv("ASSISTANT_IN_APP", "1");
  expect(await returnCard()).toBeTruthy();
  loadReturnCard.mockClear();
  vi.stubEnv("ASSISTANT_IN_APP", "");
  expect(await returnCard()).toBeNull();
  expect(loadReturnCard).not.toHaveBeenCalled();
});
