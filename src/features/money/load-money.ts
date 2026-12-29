import type { SupabaseClient } from "@supabase/supabase-js";

import { todayIso, type IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import { monthBounds } from "@/features/today/model";
import { paymentBooking, paymentText } from "@/features/travel/model";
import { isReadOnly } from "@/lib/supabase/read-only";
import { safeTimezone } from "@/lib/time/timezones";
import type { Database } from "@/types/database";
import { CURRENCY_SYMBOLS, FIXED_NAME, previousMonth, toCents, type Category, type Expense, type MoneyData, type MonthData } from "./model";
import { syncRenewals } from "./renewals-sync";
import { ensureSubscriptionsPage, loadSubscriptions, renewalsBetween, subscriptionFields, type Subscription } from "./subscriptions";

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

  const monthStart = `${today.slice(0, 7)}-01`;
  const unsaved = mayWrite ? [] : await unsavedRenewals(supabase, userId, subs.subs, null, monthStart, today);
  // Also those of subscriptions that are in the trash by now: they were paid
  const { data: paid, error: paidError } = await supabase
    .from("money_transactions")
    .select("amount")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("renewal_date", monthStart)
    .lte("renewal_date", today);
  if (paidError) throw new Error(paidError.message);

  return {
    today,
    weekStart: profile?.week_start === "sun" ? "sun" : "mon",
    currency: CURRENCY_SYMBOLS[profile?.currency ?? "PLN"] ?? "zł",
    // The field could have been hidden by the old column menu; then there are no notifications either
    showRenewals: (profile?.calendar_show_renewals ?? true) && subscriptionFields(subs.fields).renewalField?.config.show_in_calendar !== false,
    todayRenewals: profile?.today_show_renewals ?? true,
    paidThisMonth: (paid ?? []).reduce((a, t) => a + toCents(t.amount), 0) + unsaved.reduce((a, e) => a + e.amount, 0),
    subs,
  };
}

// PostgREST cuts a response at 1000 rows: longer lists are read in pages, always in a fixed order
export async function readAllPages<T>(fetchPage: (first: number, last: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await fetchPage(offset, offset + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

// Newest first, renewals and payments of every trip included
export async function readExpenses(supabase: SupabaseClient<Database>, userId: string, from: string, to: string): Promise<Expense[]> {
  const rows = await readAllPages((first, last) =>
    supabase
      .from("money_transactions")
      .select("id, date, description, amount, category_id, booking_id, renewal_date, trips(id, title, deleted_at), trip_bookings(deleted_at)")
      .eq("user_id", userId)
      .eq("kind", "expense")
      .is("deleted_at", null)
      .gte("date", from)
      .lte("date", to)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(first, last),
  );
  return rows.map((t) => {
    // Nothing leads to a trip that is in the trash, so its payment is an expense like any other
    const trip = t.trips?.deleted_at === null ? { id: t.trips.id, title: t.trips.title } : null;
    return {
      id: t.id,
      date: t.date,
      description: trip ? paymentText({ description: t.description, ...paymentBooking(t.booking_id, t.trip_bookings?.deleted_at === null) }) : t.description,
      amount: toCents(t.amount),
      categoryId: t.category_id,
      source: t.renewal_date !== null ? "renewal" : trip ? "trip" : "own",
      trip,
    };
  });
}

// Renewals are saved on entering money, and an app connected over MCP only reads: those due since the last visit are added
// to its sums as they will be saved. They have no id yet.
export async function unsavedRenewals(
  supabase: SupabaseClient<Database>,
  userId: string,
  subs: Subscription[],
  categoryId: string | null,
  from: string,
  // Not later than today
  to: string,
): Promise<Expense[]> {
  if (from > to) return [];
  const settings = await supabase.from("money_settings").select("renewals_from").eq("user_id", userId).maybeSingle();
  if (settings.error) throw new Error(settings.error.message);
  if (!settings.data) return [];
  const since = [from, settings.data.renewals_from, addDays(to as IsoDate, -5 * 366)].sort().at(-1) as IsoDate;
  const due = renewalsBetween(subs, since, to as IsoDate);
  if (due.length === 0) return [];
  // A deleted one stays deleted
  const saved = await readAllPages((first, last) =>
    supabase.from("money_transactions").select("subscription_row_id, renewal_date").eq("user_id", userId).gte("renewal_date", since).lte("renewal_date", to).order("id", { ascending: true }).range(first, last),
  );
  const keys = new Set(saved.map((t) => `${t.subscription_row_id} ${t.renewal_date}`));
  return due
    .filter(({ sub, date }) => !keys.has(`${sub.rowId} ${date}`))
    .map(({ sub, date }) => ({ id: "", date, description: sub.name, amount: sub.price ?? 0, categoryId, source: "renewal", trip: null }));
}
export const newestFirst = (expenses: Expense[]) => expenses.sort((a, b) => b.date.localeCompare(a.date));

export async function readCategories(supabase: SupabaseClient<Database>, userId: string): Promise<Category[]> {
  const { data, error } = await supabase
    .from("money_categories")
    .select("id, name, color, system_key")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw new Error(error.message);
  return data.map((c) => ({ id: c.id, name: c.system_key === "fixed" ? FIXED_NAME : c.name, color: c.color, system: c.system_key as Category["system"] }));
}

// A bad, future or too early monthParam gives the current month; a read error throws
export async function loadMonth(supabase: SupabaseClient<Database>, userId: string, monthParam?: string): Promise<MonthData> {
  // Also saves the renewals and creates the starting categories
  const money = await loadMoney(supabase, userId);
  const current = money.today.slice(0, 7);
  const { data: oldest, error } = await supabase
    .from("money_transactions")
    .select("date")
    .eq("user_id", userId)
    .eq("kind", "expense")
    .is("deleted_at", null)
    .order("date", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const first = oldest[0]?.date.slice(0, 7) ?? current;
  const firstMonth = first < current ? first : current;
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) && monthParam < current && monthParam >= firstMonth ? monthParam : current;
  const before = previousMonth(month);
  const [categories, rows, totals] = await Promise.all([
    readCategories(supabase, userId),
    readExpenses(supabase, userId, `${before}-01`, monthBounds(month).to),
    readAllPages((from, to) => supabase.rpc("money_months").order("month", { ascending: false }).order("kind", { ascending: true }).order("category_id", { ascending: true }).range(from, to)),
  ]);
  if (isReadOnly(supabase)) {
    const fixed = categories.find((c) => c.system === "fixed")?.id ?? null;
    const lastDay = monthBounds(month).to;
    rows.push(...(await unsavedRenewals(supabase, userId, money.subs.subs, fixed, `${before}-01`, lastDay < money.today ? lastDay : money.today)));
    newestFirst(rows);
  }
  const counts: Record<string, number> = {};
  for (const { category_id: id, n } of totals) if (id !== null) counts[id] = (counts[id] ?? 0) + n;
  return { ...money, month, firstMonth, categories, expenses: rows.filter((e) => e.date.startsWith(month)), previous: rows.filter((e) => e.date.startsWith(before)), counts };
}
