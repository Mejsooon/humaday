// The account in memory with some expenses and a subscription, and what the database functions of that module do, for tests and the trial
import { FIELDS } from "@/features/money/test-data";
import { TODAY, uid, USER } from "../changes/test-plan";

import { type Account } from "./test-actions";

// One account at a time
let db: Account;
export type Row = Record<string, unknown>;
export const MONEY = ["money_transactions", "money_categories", "money_limits", "money_accounts", "money_settings", "money_subscriptions", "page_rows"];
export const [CARD, FOOD, FUN, FIXED, OTHER, TRAVEL] = ["Karta", "Jedzenie", "Rozrywka", "Stale", "Inne", "Podroze"].map(uid);
const category = (name: string, color: string, position: number, system_key: string | null = null): Row => ({ id: uid(name), user_id: USER, name, color, system_key, position, deleted_at: null });
export const entry = (name: string, date: string, amount: number, o: Row = {}): Row => ({
  id: uid(name), user_id: USER, kind: "expense", date, description: name, amount, category_id: FOOD, account_id: CARD, trip_id: null, booking_id: null, point_id: null, outside: false,
  subscription_row_id: null, renewal_date: null, trips: null, trip_bookings: null, created_at: `${date}T10:00:00Z`, deleted_at: null, ...o,
});
export const byId = (table: string, id: string) => db.all(table).find((x) => x.id === id)!;
export const last = (table: string) => db.all(table).at(-1)!;

// Short ports of the functions in the migrations of Money
export function functions(): Record<string, (a: Row) => unknown> {
  const all = db.all;
  return {
    ensure_money: () => null,
    save_money_category: (a) => {
      const id = a.p_id ?? crypto.randomUUID();
      if (!a.p_id) {
        const other = byId("money_categories", OTHER);
        other.position = Number(other.position) + 1;
        all("money_categories").push({ ...category("x", "", Number(other.position) - 1), id });
      }
      const row = byId("money_categories", id as string);
      Object.assign(row, { color: a.p_color }, row.system_key === null && { name: a.p_name });
      // The last entry counts; the same limit is not written again
      if (a.p_limit !== (all("money_limits").find((l) => l.category_id === id)?.amount ?? null)) all("money_limits").push({ category_id: id, user_id: USER, month: a.p_month, amount: a.p_limit });
      return { id };
    },
    delete_money_category: ({ p_id, p_to }) => {
      byId("money_categories", p_id as string).deleted_at = "2026-11-17T15:00:00Z";
      const moved = all("money_transactions").filter((t) => t.category_id === p_id);
      for (const t of moved) t.category_id = p_to;
      return moved.map((t) => t.id);
    },
    save_money_subscription: (a) => {
      const id = a.p_row ?? crypto.randomUUID();
      // As embedded in the read of the loader
      const link = { money_subscriptions: { account_id: a.p_account } };
      if (!a.p_row) all("page_rows").push(subscription("x", {}, { id }));
      const row = byId("page_rows", id as string);
      Object.assign(row, { values: { ...(row.values as object), ...(a.p_values as object) }, remind: a.p_remind, updated_at: new Date().toISOString() }, link);
      const known = all("money_subscriptions").find((s) => s.row_id === id);
      if (known) known.account_id = a.p_account;
      else all("money_subscriptions").push({ row_id: id, user_id: USER, account_id: a.p_account });
      return id;
    },
  };
}
export const subscription = (name: string, values: object, o: Row = {}): Row => ({ id: uid(name), block_id: uid("subs"), user_id: USER, values, position: 0, parent_id: null, body: [], body_version: 0, icon: "", remind: true, created_at: "2026-10-05", updated_at: "2026-10-05", deleted_at: null, money_subscriptions: { account_id: null }, ...o });

export function seedMoneyAccount(target: Account): void {
  db = target;
  const { rpc } = db.client;
  db.client.rpc = async (name, args) => {
    const own = functions()[name];
    return own ? { data: structuredClone(own(args as Row)) as object, error: null } : rpc(name, args);
  };
  Object.assign(db.tables, {
    // Saving a change first writes the overdue renewals
    money_settings: [{ user_id: USER, default_account_id: CARD, renewals_from: TODAY }],
    money_accounts: [{ id: CARD, user_id: USER, name: "Karta", archived_at: null, deleted_at: null }],
    money_categories: [category("Jedzenie", "#3f7350", 0), category("Rozrywka", "#b45309", 1), category("Stale", "#a16207", 2, "fixed"), category("Podroze", "#0e7490", 3, "trip"), category("Inne", "#71717a", 4, "other")],
    // From before limits went away: a save must not change it
    money_limits: [{ category_id: FOOD, user_id: USER, month: "2026-10-01", amount: 900 }],
    money_transactions: [entry("Biedronka", "2026-11-16", 86.4), entry("Kino", "2026-11-10", 38, { category_id: FUN }), entry("Koncert", "2026-09-10", 120, { category_id: FUN, deleted_at: "2026-11-01" })],
    trips: [{ id: uid("Lizbona"), user_id: USER, title: "Lizbona", deleted_at: null }],
    money_subscriptions: [],
    pages: [{ id: uid("page"), user_id: USER, template_key: "subscriptions", is_system: true, hidden: false, deleted_at: null, "page_blocks.type": "table", page_blocks: [{ id: uid("subs"), page_fields: FIELDS.map((f) => ({ ...f, is_title: f.isTitle })) }] }],
    page_rows: [subscription("Netflix", { n: "Netflix", p: { amount: 43, cycle: "month" }, r: "2026-11-30", k: "Rozrywka", a: true })],
  });
}
