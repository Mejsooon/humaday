import type { SupabaseClient } from "@supabase/supabase-js";

import { todayIso } from "@/components/controls/calendar-math";
import { isReadOnly } from "@/lib/supabase/read-only";
import { safeTimezone } from "@/lib/time/timezones";
import type { Database } from "@/types/database";
import { CURRENCY_SYMBOLS, toCents, type MoneyData } from "./model";
import { syncRenewals } from "./renewals-sync";
import { ensureSubscriptionsPage, loadSubscriptions, subscriptionFields } from "./subscriptions";

// A read error throws
export async function loadMoney(supabase: SupabaseClient<Database>, userId: string): Promise<MoneyData> {
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("timezone, week_start, currency, calendar_show_renewals, today_show_renewals")
    .eq("user_id", userId)
    .maybeSingle();
  if (profileError) throw new Error(profileError.message);
  const timezone = safeTimezone(profile?.timezone);
  const today = todayIso(timezone);

  // The module first (it takes over the user's older page), then renewals: the other way round those from the first
  // month would be lost
  let subs = await loadSubscriptions(supabase, userId, today, timezone);
  const mayWrite = !isReadOnly(supabase);
  if (subs === null && !mayWrite) subs = { pageId: "", blockId: "", hidden: false, fields: [], rows: [], subs: [] };
  if (subs === null) {
    const { data: pageId, error } = await ensureSubscriptionsPage(supabase);
    if (error) throw new Error(error.message);
    subs = await loadSubscriptions(supabase, userId, today, timezone, pageId);
    if (subs === null) throw new Error("Brak strony systemowej Subskrypcje");
  }
  // A failed save does not block the screen: the date stays, so the next visit tries again
  const synced = mayWrite ? await syncRenewals(supabase, userId, today, subs).catch(() => ({ ok: false })) : { ok: true };
  if (!synced.ok) console.error("Nie udało się zapisać odnowień subskrypcji");

  // Also those of subscriptions that are in the trash by now: they were paid
  const { data: paid, error: paidError } = await supabase
    .from("money_transactions")
    .select("amount")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("renewal_date", `${today.slice(0, 7)}-01`)
    .lte("renewal_date", today);
  if (paidError) throw new Error(paidError.message);

  return {
    today,
    weekStart: profile?.week_start === "sun" ? "sun" : "mon",
    currency: CURRENCY_SYMBOLS[profile?.currency ?? "PLN"] ?? "zł",
    // The field could have been hidden by the old column menu; then there are no notifications either
    showRenewals: (profile?.calendar_show_renewals ?? true) && subscriptionFields(subs.fields).renewalField?.config.show_in_calendar !== false,
    todayRenewals: profile?.today_show_renewals ?? true,
    paidThisMonth: (paid ?? []).reduce((a, t) => a + toCents(t.amount), 0),
    subs,
  };
}
