import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));

import { FRI, NOW, TODAY, uid } from "../changes/test-plan";
import { refOf } from "./core";
import { money } from "./money";
import { carryOut, envOf, openAccount, plan, quiet, tables, type Account } from "./test-actions";
import { byId, last, MONEY, seedMoneyAccount } from "./test-money";

let db: Account;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  quiet();
  db = openAccount();
  seedMoneyAccount(db);
  createClient.mockImplementation(async () => db.client);
});
afterEach(() => void vi.useRealTimers());

// Carries it out, looks at the result, and everything goes back
async function roundTrip(name: string, input: object, look: () => void) {
  const before = tables(db, ...MONEY);
  const { planned, undo } = await carryOut(db, name, input);
  look();
  expect(tables(db, ...MONEY)).not.toEqual(before);
  expect(await undo()).toMatchObject({ ok: true });
  expect(tables(db, ...MONEY)).toEqual(before);
  return planned;
}

describe("money for the agent", () => {
  it("adds, changes, pauses and deletes a subscription", async () => {
    const netflix = refOf(uid("Netflix"));
    await roundTrip("save_subscription", { name: "Spotify", price: 23.99, next: FRI, kind: "rozrywka", active: false }, () => {
      expect(last("page_rows")).toMatchObject({ values: { n: "Spotify", p: { amount: 23.99, cycle: "month" }, r: FRI, k: "Rozrywka", a: false } });
      expect(last("money_subscriptions")).toMatchObject({ account_id: null });
    });
    await roundTrip("save_subscription", { id: netflix, price: 49 }, () => expect(byId("page_rows", uid("Netflix")).values).toMatchObject({ n: "Netflix", p: { amount: 49, cycle: "month" }, r: "2026-11-30", a: true }));
    await roundTrip("save_subscription", { id: netflix, active: false }, () => expect(byId("page_rows", uid("Netflix")).values).toMatchObject({ a: false }));
    await roundTrip("delete_subscription", { id: netflix }, () => expect(byId("page_rows", uid("Netflix")).deleted_at).not.toBeNull());
  });

  it("says what is wrong", async () => {
    await expect(plan(db, "save_subscription", { name: "X", price: 10, next: TODAY })).rejects.toThrow(/od jutra/);
    await expect(plan(db, "save_subscription", { name: "X", price: 10 })).rejects.toThrow(/name, price i next/);
    await expect(plan(db, "delete_subscription", { id: "#00000000" })).rejects.toThrow(/Nie ma takiej subskrypcji/);
  });

  it("lists subscriptions with references, by name or by the date of the next renewal", async () => {
    const line = `${refOf(uid("Netflix"))} subskrypcja „Netflix”: 43 zł co miesiąc, odnowienie 2026-11-30, Rozrywka`;
    expect(await money.list(envOf(db), {})).toEqual([line]);
    expect(await money.list(envOf(db), { name: "netfl" })).toEqual([line]);
    expect(await money.list(envOf(db), { from: "2026-11-20", to: "2026-11-30" })).toEqual([line]);
    expect(await money.list(envOf(db), { to: "2026-11-29" })).toEqual([]);
  });
});
