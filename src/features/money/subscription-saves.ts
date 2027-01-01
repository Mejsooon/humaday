// Saves of subscriptions: the change shows at once and the save runs in the background. Expenses have a scope of their
// own, because their changes need the month's data.
import { restoreRow } from "@/features/pages/actions";
import type { ActionResult } from "@/lib/action-result";
import { save, savedToast, useSaves } from "@/lib/saves";
import type { MoneyData } from "./model";
import { deleteSubscription, undoAddSubscription, undoSubscription, type SubUndo } from "./subscription-actions";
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
const removeSub = (id: string) => changeSubs((subs) => subs.filter((s) => s.rowId !== id));

export function changeSubscription(sub: Subscription, patch: Partial<Subscription>, send: () => Promise<ActionResult & { undo?: SubUndo }>, text: string) {
  const key = sub.rowId;
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, sub[k as keyof Subscription]])) as Partial<Subscription>;
  void save({
    scope: SCOPE,
    key,
    change: patchSub(key, patch),
    send,
    onSaved: ({ undo }) => savedToast(text, undo && (() => save({ scope: SCOPE, key, change: patchSub(key, before), send: () => undoSubscription(undo) }))),
  });
}

export function removeSubscription(sub: Subscription) {
  const key = sub.rowId;
  void save({
    scope: SCOPE,
    key,
    change: removeSub(key),
    send: () => deleteSubscription(key),
    onSaved: () =>
      savedToast(`Usunięto „${sub.name}”`, () =>
        save({ scope: SCOPE, key, change: changeSubs((subs) => (subs.some((s) => s.rowId === key) ? subs : [...subs, sub])), send: () => restoreRow(key) }),
      ),
  });
}

export const undoNewSubscription = (id: string) => save({ scope: SCOPE, key: id, change: removeSub(id), send: () => undoAddSubscription(id) });

export function saveRenewalSetting(patch: Partial<Pick<MoneyData, "showRenewals" | "todayRenewals">>, send: () => Promise<ActionResult>, text?: string) {
  void save({ scope: SCOPE, key: Object.keys(patch)[0], change: (d: MoneyData) => ({ ...d, ...patch }), send, onSaved: () => text && savedToast(text) });
}
