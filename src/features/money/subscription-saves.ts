// Saves of subscriptions: the change shows at once and the save runs in the background. Expenses have a scope of their
// own, because their changes need the month's data.
import { toast } from "sonner";

import type { ActionResult } from "@/lib/action-result";
import { save, useSaves } from "@/lib/saves";
import type { MoneyData } from "./model";
import { deleteSubscription } from "./subscription-actions";
import type { Subscription } from "./subscriptions";

const SCOPE = "subscriptions";
type Change = (d: MoneyData) => MoneyData;

export const useSubscriptionSaves = (server: MoneyData) => useSaves(SCOPE, server, server);

const changeSubs = (change: (subs: Subscription[]) => Subscription[]): Change => (d) => ({ ...d, subs: { ...d.subs, subs: change(d.subs.subs) } });
// Only the changed fields, so changes waiting in the queue add up
const patchSub = (id: string, patch: Partial<Subscription>) =>
  changeSubs((subs) =>
    subs.map((s) => {
      if (s.rowId !== id) return s;
      const next = { ...s, ...patch };
      return { ...next, soon: next.active && next.days !== null && next.days <= 7 };
    }),
  );

// `text` is for what the screen does not show
export function changeSubscription(sub: Subscription, patch: Partial<Subscription>, send: () => Promise<ActionResult>, text?: string) {
  void save({ scope: SCOPE, key: sub.rowId, change: patchSub(sub.rowId, patch), send, onSaved: () => text && toast(text) });
}

export function removeSubscription(id: string) {
  void save({ scope: SCOPE, key: id, deletes: true, change: changeSubs((subs) => subs.filter((s) => s.rowId !== id)), send: () => deleteSubscription(id) });
}

export function saveRenewalSetting(patch: Partial<Pick<MoneyData, "showRenewals" | "todayRenewals">>, send: () => Promise<ActionResult>) {
  void save({ scope: SCOPE, key: Object.keys(patch)[0], change: (d: MoneyData) => ({ ...d, ...patch }), send });
}
