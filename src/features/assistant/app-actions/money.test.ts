import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));

import { FRI, NOW, TODAY, uid } from "../changes/test-plan";
import { refOf } from "./core";
import { money } from "./money";
import { carryOut, envOf, openAccount, plan, quiet, tables, type Account } from "./test-actions";
import { byId, CARD, entry, FIXED, FOOD, FUN, last, MONEY, OTHER, seedMoneyAccount, TRAVEL } from "./test-money";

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
  it("no account number leaves the app, whatever stands between its digits", async () => {
    byId("money_transactions", uid("Kino")).description = "Zwrot 12\u00a03456  7890\t1234–5678 9012";
    const list = async () => (await money.list(envOf(db), {})).join("\n");
    expect(await list()).toContain("„Zwrot …”");
    byId("money_transactions", uid("Kino")).description = "Kino 2026-11-14 18:30";
    expect(await list()).toContain("„Kino 2026-11-14 18:30”");
  });

  it("adds an expense, today or on the given day", async () => {
    const planned = await roundTrip("save_transaction", { amount: 24.5, name: "Lidl", category: "jedzenie" }, () => expect(last("money_transactions")).toMatchObject({ kind: "expense", amount: 24.5, date: TODAY, category_id: FOOD, account_id: CARD }));
    expect(planned.card.rows[0]).toEqual(["Lidl", "", "24,50 zł · Jedzenie · dziś"]);
    await roundTrip("save_transaction", { amount: 32, name: "Taksówka", category: refOf(OTHER), date: "2026-11-16" }, () => expect(last("money_transactions")).toMatchObject({ amount: 32, date: "2026-11-16", category_id: OTHER }));
  });

  it("changes only the given fields of an expense", async () => {
    await roundTrip("save_transaction", { id: refOf(uid("Biedronka")), amount: 90, category: "Rozrywka" }, () => expect(byId("money_transactions", uid("Biedronka"))).toMatchObject({ amount: 90, category_id: FUN, date: "2026-11-16", description: "Biedronka" }));
  });

  it("deletes expenses after a click", async () => {
    const ids = [refOf(uid("Biedronka")), refOf(uid("Kino"))];
    expect(await plan(db, "delete_transaction", { ids })).toMatchObject({ needsClick: true, card: { rows: [["2 wydatki", expect.stringContaining("Kino 38 zł"), ""]] } });
    await roundTrip("delete_transaction", { ids }, () => expect(db.all("money_transactions").every((t) => t.deleted_at)).toBe(true));
  });

  it("adds a category, changes one without touching its old limit, and deletes one with its expenses moved", async () => {
    await roundTrip("save_category", { name: "Zwierzęta" }, () => expect(last("money_categories")).toMatchObject({ name: "Zwierzęta", position: 4 }));
    await roundTrip("save_category", { id: refOf(FOOD), color: "szary" }, () => {
      expect(byId("money_categories", FOOD)).toMatchObject({ name: "Jedzenie", color: "#71717a" });
      expect(db.all("money_limits")).toEqual([expect.objectContaining({ amount: 900, month: "2026-10-01" })]);
    });
    await roundTrip("delete_category", { id: refOf(FUN), to: "Inne" }, () => expect(db.all("money_transactions").filter((t) => t.category_id === OTHER)).toHaveLength(2));
  });

  it("refuses an amount in another currency than that of the account, and takes its own by code or symbol", async () => {
    const lunch = { amount: 12, name: "Lunch", category: "Jedzenie" };
    const sub = { name: "Spotify", price: 12, next: "2026-12-01" };
    for (const currency of ["USD", "usd", "$", "CHF"]) await expect(plan(db, "save_transaction", { ...lunch, currency })).rejects.toThrow(/Konto jest w PLN.*kursie/);
    await expect(plan(db, "save_subscription", { ...sub, currency: "USD" })).rejects.toThrow("Konto jest w PLN");
    for (const currency of ["PLN", "zł", null]) expect((await plan(db, "save_transaction", { ...lunch, currency })).card.rows[0][2]).toContain("12 zł");

    db.tables.profiles[0].currency = "USD";
    expect((await plan(db, "save_transaction", { ...lunch, currency: "USD" })).card.rows[0][2]).toContain("12 $");
    await expect(plan(db, "save_transaction", { ...lunch, currency: "PLN" })).rejects.toThrow("Konto jest w USD ($)");
    expect(await money.always!(envOf(db))).toEqual([expect.stringContaining("Waluta konta: USD ($).")]);
  });

  it("without a fitting category it tells to ask, and does not guess", async () => {
    await expect(plan(db, "save_transaction", { amount: 120, name: "Karma" })).rejects.toThrow(/Nie zgaduj.*save_category.*„Jedzenie”/);
    await expect(plan(db, "save_transaction", { amount: 120, name: "Karma", category: "Zwierzęta" })).rejects.toThrow(/„Zwierzęta”.*Nie zgaduj/);
  });

  it("leaves renewals to subscriptions and payments of trips to Travel", async () => {
    const lisbon = { trip_id: uid("Lizbona"), category_id: TRAVEL, trips: { id: uid("Lizbona"), title: "Lizbona", deleted_at: null } };
    db.all("money_transactions").push(entry("Netflix", "2026-10-30", 43, { renewal_date: "2026-10-30", category_id: FIXED }), entry("Hotel", "2026-11-12", 300, lisbon));
    await expect(plan(db, "save_transaction", { id: refOf(uid("Netflix")), amount: 1 })).rejects.toThrow(/save_subscription/);
    await expect(plan(db, "save_transaction", { id: refOf(uid("Hotel")), amount: 1 })).rejects.toThrow(/Podróże/);
    await expect(plan(db, "delete_transaction", { ids: [refOf(uid("Hotel"))] })).rejects.toThrow(/Podróże/);
    await expect(plan(db, "delete_transaction", { ids: [refOf(uid("Netflix"))] })).rejects.toThrow(/odnowienie/);
    for (const category of ["Subskrypcje", "Podroze"]) await expect(plan(db, "save_transaction", { amount: 5, name: "X", category })).rejects.toThrow(/Nie wiadomo/);
    // What a trip was paid for belongs to another module, which this one may not read
    const lines = async (mayUse: boolean) => (await money.list({ ...envOf(db), mayUse: () => mayUse }, {})).join("\n");
    expect(await lines(true)).toContain("wyjazd „Lizbona”");
    expect(await lines(true)).toContain("„Hotel”");
    expect(await lines(false)).not.toMatch(/Lizbona|Hotel/);
    expect(await lines(false)).toContain("300 zł, Podroze, z wyjazdu");
  });

  it("counts a renewal that is due but not saved yet, once", async () => {
    Object.assign(db.all("page_rows")[0].values as object, { r: "2026-10-05" });
    db.all("money_settings")[0].renewals_from = "2026-10-01";
    const renewals = async () => (await money.list(envOf(db), { from: "2026-10-01", to: "2026-11-17" })).filter((l) => l.includes("odnowienie subskrypcji"));
    const line = (date: string) => `${date} wydatek „Netflix” 43 zł, Subskrypcje, odnowienie subskrypcji`;
    expect(await renewals()).toEqual([line("2026-11-05"), line("2026-10-05")]);
    // One deleted by hand does not come back
    db.all("money_transactions").push(entry("Odnowienie", "2026-11-05", 43, { subscription_row_id: db.all("page_rows")[0].id, renewal_date: "2026-11-05", deleted_at: "2026-11-12" }));
    expect(await renewals()).toEqual([line("2026-10-05")]);
  });

  it("before the starting set of categories it saves nothing, so an undo cannot erase that set", async () => {
    db.tables.money_categories = [];
    await expect(plan(db, "save_category", { name: "Zwierzęta" })).rejects.toThrow(/otworzyła Wydatki/);
    await expect(plan(db, "save_transaction", { amount: 5, name: "Kawa", category: "Rozrywka" })).rejects.toThrow(/otworzyła Wydatki/);
  });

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
    const refused = (name: string, input: object, reason: RegExp) => expect(plan(db, name, input)).rejects.toThrow(reason);
    await refused("save_transaction", { name: "Kawa", category: "Jedzenie" }, /zapytaj/);
    await refused("save_transaction", { amount: 10, name: "Coś", category: "Jedzenie", date: FRI }, /przyszłości/);
    await refused("save_transaction", { id: refOf(uid("Koncert")), amount: 10 }, /Nie ma takiej rzeczy/);
    await refused("save_category", { name: "jedzenie" }, /już jest/);
    await refused("delete_category", { id: refOf(FIXED), to: "Inne" }, /nie można usunąć/);
    await refused("delete_category", { id: refOf(FUN), to: "Subskrypcje" }, /Wydatki mogą przejść/);
    await expect(plan(db, "save_subscription", { name: "X", price: 10, next: TODAY })).rejects.toThrow(/od jutra/);
    await expect(plan(db, "save_subscription", { name: "X", price: 10 })).rejects.toThrow(/name, price i next/);
    await expect(plan(db, "delete_subscription", { id: "#00000000" })).rejects.toThrow(/Nie ma takiej subskrypcji/);
  });

  it("lists the month with sums of categories", async () => {
    const biedronka = `${refOf(uid("Biedronka"))} 2026-11-16 wydatek „Biedronka” 86,40 zł, Jedzenie`;
    const lines = await money.list(envOf(db), {});
    expect(lines).toEqual(expect.arrayContaining([biedronka, `${refOf(FOOD)} kategoria wydatków „Jedzenie”`, `${refOf(FIXED)} kategoria wydatków „Subskrypcje”, wypełnia się sama`]));
    expect(await money.list(envOf(db), { from: "2026-11-01", to: "2026-11-17" })).toEqual(["Razem 124,40 zł, 2 wydatki: Jedzenie 86,40 zł, Rozrywka 38 zł.", biedronka, expect.stringContaining("Kino")]);
    expect((await money.list(envOf(db), { name: "kino" })).at(1)).toContain("„Kino” 38 zł");
  });

  it("lists subscriptions with references, by name or by the date of the next renewal", async () => {
    const line = `${refOf(uid("Netflix"))} subskrypcja „Netflix”: 43 zł co miesiąc, odnowienie 2026-11-30, Rozrywka`;
    expect(await money.list(envOf(db), {})).toContain(line);
    expect(await money.list(envOf(db), { name: "netfl" })).toEqual([line]);
    expect(await money.list(envOf(db), { from: "2026-11-20", to: "2026-11-30" })).toEqual([line]);
    expect(await money.list(envOf(db), { from: "2026-11-20", to: "2026-11-29" })).toEqual([]);
  });
});
