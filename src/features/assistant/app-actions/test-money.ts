// The account in memory with a subscription, and what the database functions of that module do, for tests and the trial
import { FIELDS } from "@/features/money/test-data";
import { TODAY, uid, USER } from "../changes/test-plan";

import { type Account } from "./test-actions";

// One account at a time
let db: Account;
export type Row = Record<string, unknown>;
export const MONEY = ["money_subscriptions", "page_rows"];
export const byId = (table: string, id: string) => db.all(table).find((x) => x.id === id)!;
export const last = (table: string) => db.all(table).at(-1)!;

// Short ports of the functions in the migrations of Money
export function functions(): Record<string, (a: Row) => unknown> {
  const all = db.all;
  return {
    ensure_money: () => null,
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
    money_settings: [{ user_id: USER, default_account_id: uid("Karta"), renewals_from: TODAY }],
    money_accounts: [{ id: uid("Karta"), user_id: USER, name: "Karta", archived_at: null, deleted_at: null }],
    money_categories: [{ id: uid("Stale"), user_id: USER, name: "Stałe płatności", system_key: "fixed", deleted_at: null }],
    money_transactions: [],
    money_subscriptions: [],
    pages: [{ id: uid("page"), user_id: USER, template_key: "subscriptions", is_system: true, hidden: false, deleted_at: null, "page_blocks.type": "table", page_blocks: [{ id: uid("subs"), page_fields: FIELDS.map((f) => ({ ...f, is_title: f.isTitle })) }] }],
    page_rows: [subscription("Netflix", { n: "Netflix", p: { amount: 43, cycle: "month" }, r: "2026-11-30", k: "Rozrywka", a: true })],
  });
}
