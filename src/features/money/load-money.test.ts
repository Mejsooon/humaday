import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fakeTable } from "@/test-utils/fake-supabase";

const { loadSubscriptions, ensureSubscriptionsPage, syncRenewals } = vi.hoisted(() => ({
  loadSubscriptions: vi.fn(),
  ensureSubscriptionsPage: vi.fn(),
  syncRenewals: vi.fn(),
}));
vi.mock("./subscriptions", async (original) => ({ ...(await original<object>()), loadSubscriptions, ensureSubscriptionsPage }));
vi.mock("./renewals-sync", () => ({ syncRenewals }));

import { loadMoney, loadMonth } from "./load-money";

const SUBS = { pageId: "s", blockId: "b", hidden: false, fields: [], rows: [], subs: [] };

let tables: Record<string, ReturnType<typeof fakeTable>>;
const load = () => loadMoney({ from: (t: string) => tables[t] } as never, "u1");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-17T12:00:00Z"), toFake: ["Date"] });
  vi.clearAllMocks();
  loadSubscriptions.mockResolvedValue(SUBS);
  ensureSubscriptionsPage.mockResolvedValue({ data: "s", error: null });
  syncRenewals.mockResolvedValue({ ok: true });
  tables = {
    profiles: fakeTable({ single: { timezone: "Europe/Warsaw", week_start: "sun", currency: "EUR", calendar_show_renewals: false, today_show_renewals: true } }),
    money_transactions: fakeTable({ data: [{ amount: 19.99 }, { amount: 43 }] }),
  };
});
afterEach(() => vi.useRealTimers());

it("gives the subscriptions, the currency symbol and what was already paid this month", async () => {
  expect(await load()).toEqual({ today: "2026-11-17", weekStart: "sun", currency: "€", showRenewals: false, todayRenewals: true, paidThisMonth: 6299, subs: SUBS });
  expect(tables.money_transactions.is).toHaveBeenCalledWith("deleted_at", null);
  expect(tables.money_transactions.gte).toHaveBeenCalledWith("renewal_date", "2026-11-01");
  expect(tables.money_transactions.lte).toHaveBeenCalledWith("renewal_date", "2026-11-17");
  // The renewals of today are saved before they are counted
  expect(syncRenewals).toHaveBeenCalledWith(expect.anything(), "u1", "2026-11-17", SUBS);
  expect(syncRenewals.mock.invocationCallOrder[0]).toBeLessThan(tables.money_transactions.select.mock.invocationCallOrder[0]);
});

it("renewals in the calendar: on only when both the profile and the field are on", async () => {
  const field = (show_in_calendar?: boolean) => ({ ...SUBS, fields: [{ id: "r", name: "Data", type: "renewal", position: 0, isTitle: false, config: { system: true, show_in_calendar } }] });
  tables.profiles = fakeTable({ single: { timezone: "Europe/Warsaw", calendar_show_renewals: true } });
  for (const [shown, result] of [[undefined, true], [true, true], [false, false]] as const) {
    loadSubscriptions.mockResolvedValue(field(shown));
    expect([shown, (await load()).showRenewals]).toEqual([shown, result]);
  }
});

it("a failed renewal save does not block the read", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  syncRenewals.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("sieć"));
  expect((await load()).subs).toBe(SUBS);
  expect((await load()).subs).toBe(SUBS);
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});

it("without the system page it creates it first, then saves renewals", async () => {
  loadSubscriptions.mockResolvedValueOnce(null);
  expect((await load()).subs).toBe(SUBS);
  expect(ensureSubscriptionsPage.mock.invocationCallOrder[0]).toBeLessThan(syncRenewals.mock.invocationCallOrder[0]);
  // The second read goes by id: an identical GET would get the memoized missing page in the same render
  expect(loadSubscriptions.mock.calls.map((c) => c[4])).toEqual([undefined, "s"]);
});

it("a read error throws instead of showing zeros", async () => {
  tables.money_transactions = fakeTable({ error: { message: "x" } });
  await expect(load()).rejects.toThrow("x");
});

it("the month: renewals, trips and own expenses in cents, a future or bad month gives the current one", async () => {
  const expense = (o: object) => ({ id: "x", date: "2026-11-05", description: "Kino", amount: 19.99, category_id: "fun", booking_id: null, renewal_date: null, trips: null, trip_bookings: null, ...o });
  const rows = [
    expense({}),
    expense({ id: "sub", renewal_date: "2026-11-05", category_id: "fixed" }),
    expense({ id: "trip", trips: { id: "lis", title: "Lizbona", deleted_at: null } }),
    // Of a trip in the trash: nothing leads to it
    expense({ id: "gone", trips: { id: "gda", title: "Gdańsk", deleted_at: "2026-11-01" } }),
    expense({ id: "october", date: "2026-10-31" }),
  ];
  tables.money_transactions = fakeTable({ data: rows });
  tables.money_categories = fakeTable({ data: [{ id: "fixed", name: "Stałe płatności", color: "#a16207", system_key: "fixed" }] });
  const totals = fakeTable({ data: [{ month: "2026-11-01", kind: "expense", category_id: "fun", total: 1, n: 3 }, { month: "2026-10-01", kind: "expense", category_id: "fun", total: 1, n: 1 }] });
  const read = (month?: string) => loadMonth({ from: (t: string) => tables[t], rpc: () => totals } as never, "u1", month);
  const d = await read();
  expect(d.expenses.map((e) => [e.id, e.source, e.amount])).toEqual([["x", "own", 1999], ["sub", "renewal", 1999], ["trip", "trip", 1999], ["gone", "own", 1999]]);
  expect(d.previous.map((e) => e.id)).toEqual(["october"]);
  expect([d.categories[0].name, d.counts]).toEqual(["Subskrypcje", { fun: 4 }]);
  for (const bad of ["2027-01", "x", "2026-13"]) expect((await read(bad)).month).toBe("2026-11");
});
