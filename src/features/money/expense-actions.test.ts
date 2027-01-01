import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeTable } from "@/test-utils/fake-supabase";

const { getUser, from, rpc, refresh } = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn(), rpc: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, from, rpc }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ refresh }));

import { addExpense, deleteCategory, saveCategory, updateExpense, type ExpenseInput } from "./expense-actions";

const ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
const uuid = (n: number) => `a1000000-0000-4000-8000-00000000000${n}`;
const [EXPENSE, ACCOUNT, FOOD, TRAVEL] = [1, 2, 3, 4].map(uuid);
const lidl: ExpenseInput = { amount: 1999, date: "2026-11-16", description: " Lidl ", categoryId: FOOD };
const stored = { date: "2026-11-05", description: "Kino", amount: 43.99, category_id: TRAVEL, renewal_date: null, trips: null };

let tables: Record<string, ReturnType<typeof fakeTable>>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-11-17T12:00:00Z"), toFake: ["Date"] });
  getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
  rpc.mockResolvedValue({ data: null, error: null });
  tables = {
    profiles: fakeTable({ single: { timezone: "Europe/Warsaw" } }),
    money_settings: fakeTable({ single: { default_account_id: ACCOUNT } }),
    money_categories: fakeTable({ single: { system_key: null } }),
    money_transactions: fakeTable({ single: { id: EXPENSE, ...stored } }),
    money_limits: fakeTable({ data: [{ amount: 900 }] }),
  };
  from.mockImplementation((t: string) => tables[t]);
});
afterEach(() => void vi.useRealTimers());

describe("expenses", () => {
  it("redirects to /logowanie without a session", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(addExpense(lidl)).rejects.toThrow("REDIRECT:/logowanie");
  });

  it("goes to the default account without asking about it", async () => {
    expect(await addExpense(lidl)).toEqual({ ok: true, id: EXPENSE });
    expect(rpc).toHaveBeenCalledWith("ensure_money", { p_month: "2026-11-01" });
    expect(tables.money_transactions.insert).toHaveBeenCalledWith({ user_id: "u1", kind: "expense", account_id: ACCOUNT, date: "2026-11-16", description: "Lidl", amount: 19.99, category_id: FOOD });
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses a bad amount, an empty description, a future day and a category of another screen", async () => {
    expect(await addExpense({ ...lidl, amount: 0 })).toMatchObject({ ok: false });
    expect(await addExpense({ ...lidl, description: " " })).toMatchObject({ ok: false });
    expect(await addExpense({ ...lidl, date: "2026-11-18" })).toMatchObject({ ok: false });
    for (const system_key of ["fixed", "trip"]) {
      tables.money_categories = fakeTable({ single: { system_key } });
      expect(await addExpense(lidl)).toEqual({ ok: false, message: "Wybierz kategorię." });
    }
    expect(tables.money_transactions.insert).not.toHaveBeenCalled();
  });

  it("an old expense keeps its trip category", async () => {
    tables.money_categories = fakeTable({ single: { system_key: "trip" } });
    expect(await updateExpense(EXPENSE, { ...lidl, categoryId: TRAVEL })).toEqual({ ok: true });
    expect(tables.money_transactions.update).toHaveBeenCalledWith({ date: "2026-11-16", description: "Lidl", amount: 19.99, category_id: TRAVEL });
  });

  it("does not change a renewal or a payment of a live trip", async () => {
    for (const [change, message] of [[{ renewal_date: "2026-11-05" }, /Subskrypcjach/], [{ trips: { deleted_at: null } }, /Podróżach/]] as const) {
      tables.money_transactions = fakeTable({ single: { ...stored, ...change } });
      expect(await updateExpense(EXPENSE, lidl)).toMatchObject({ ok: false, message: expect.stringMatching(message) });
      expect(tables.money_transactions.update).not.toHaveBeenCalled();
    }
  });
});

describe("categories", () => {
  it("a change passes the stored limit on, and a new one has none", async () => {
    rpc.mockResolvedValue({ data: { id: FOOD }, error: null });
    await saveCategory({ id: FOOD, name: "Jedzenie", color: "#3f7350" });
    expect(rpc).toHaveBeenLastCalledWith("save_money_category", { p_id: FOOD, p_name: "Jedzenie", p_color: "#3f7350", p_limit: 900, p_month: "2026-11-01" });
    expect(await saveCategory({ name: "Zwierzęta", color: "#be185d" })).toMatchObject({ ok: true, id: FOOD });
    expect(rpc).toHaveBeenLastCalledWith("save_money_category", expect.objectContaining({ p_id: null, p_limit: null }));
  });

  it("explains a taken name, also the displayed one of the renewals category", async () => {
    expect(await saveCategory({ name: "subskrypcje", color: "#be185d" })).toEqual({ ok: false, message: "Taka kategoria już jest." });
    rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ data: null, error: { code: "23505", message: "" } });
    expect(await saveCategory({ name: "Dom", color: "#be185d" })).toEqual({ ok: false, message: "Taka kategoria już jest." });
  });

  it("deleting, and a built-in one stays", async () => {
    rpc.mockResolvedValueOnce({ data: [EXPENSE], error: null });
    expect(await deleteCategory(FOOD, TRAVEL)).toEqual({ ok: true });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "category_not_deletable" } });
    expect(await deleteCategory(FOOD, TRAVEL)).toEqual({ ok: false, message: "Tej kategorii nie można usunąć." });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    expect(await deleteCategory(FOOD, TRAVEL)).toEqual({ ok: false, message: ERROR });
  });
});
