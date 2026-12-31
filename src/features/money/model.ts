// Amounts are whole cents; zloty exist only in the database and in finished texts.
import type { Kpi } from "@/components/kpi-row";
import { formatDatePl, type IsoDate } from "@/components/controls/calendar-math";
import { MONTHS_GENITIVE } from "@/features/calendar/pl";
import { addDays } from "@/features/calendar/view-range";
import { plPlural } from "@/features/sport/model";
import { locative, monthNameOf } from "@/features/sport/stats-model";
import { monthBounds } from "@/features/today/model";
import { renewalsBetween, subscriptionFields, subsTotals, type Subscription, type SubscriptionsData } from "./subscriptions";

export type MoneyData = {
  today: IsoDate;
  weekStart: "mon" | "sun";
  // a symbol, such as "zł"
  currency: string;
  showRenewals: boolean;
  todayRenewals: boolean;
  // this month's renewals until today, as they were saved: a later price change does not touch them
  paidThisMonth: number;
  subs: SubscriptionsData;
};

export type Category = { id: string; name: string; color: string; system: "fixed" | "trip" | "other" | null };
// An expense. Renewals and payments of trips are among them, once each: their own screens write them, so here they can
// only be looked at (a renewal can also be deleted).
export type Expense = {
  id: string;
  date: IsoDate;
  description: string;
  // negative only for a refund of a trip
  amount: number;
  categoryId: string | null;
  source: "own" | "renewal" | "trip";
  trip: { id: string; title: string } | null;
};
export type MonthData = MoneyData & {
  // "RRRR-MM"
  month: string;
  firstMonth: string;
  categories: Category[];
  // newest first
  expenses: Expense[];
  // of the whole month before
  previous: Expense[];
  // the number of expenses of a category in all months
  counts: Record<string, number>;
};

// Changes that are still being saved, on the screen of any month. before null = a new one, after null = a deleted one.
export function changeExpense(d: MonthData, before: Expense | null, after: Expense | null): MonthData {
  const id = (after ?? before)?.id;
  if (before === null && [...d.expenses, ...d.previous].some((e) => e.id === id)) return d;
  const place = (list: Expense[], month: string) => {
    const at = list.findIndex((e) => e.id === id);
    if (after && at !== -1 && list[at].date === after.date) return list.with(at, after);
    const rest = list.filter((e) => e.id !== id);
    if (!after?.date.startsWith(month)) return rest;
    const next = rest.findIndex((e) => e.date <= after.date);
    return rest.toSpliced(next === -1 ? rest.length : next, 0, after);
  };
  const counts = { ...d.counts };
  // The data may have come after the save and count this change already
  const shown = [...d.expenses, ...d.previous].find((e) => e.id === id);
  const isCounted = before !== null && (shown ? shown.categoryId !== before.categoryId : [d.month, previousMonth(d.month)].includes(before.date.slice(0, 7)));
  if (!isCounted && before?.categoryId) counts[before.categoryId] = Math.max(0, (counts[before.categoryId] ?? 0) - 1);
  if (!isCounted && after?.categoryId) counts[after.categoryId] = (counts[after.categoryId] ?? 0) + 1;
  const month = after?.date.slice(0, 7);
  return { ...d, firstMonth: month && month < d.firstMonth ? month : d.firstMonth, expenses: place(d.expenses, d.month), previous: place(d.previous, previousMonth(d.month)), counts };
}

// `moved` = only these expenses, for undo
export function moveExpenses(d: MonthData, fromId: string, toId: string, moved?: string[]): MonthData {
  const move = (list: Expense[]) => list.map((e) => (e.categoryId === fromId && (!moved || moved.includes(e.id)) ? { ...e, categoryId: toId } : e));
  const n = moved?.length ?? d.counts[fromId] ?? 0;
  return { ...d, expenses: move(d.expenses), previous: move(d.previous), counts: { ...d.counts, [fromId]: (d.counts[fromId] ?? 0) - n, [toId]: (d.counts[toId] ?? 0) + n } };
}

// The database keeps this category under its former name, "Stałe płatności"
export const FIXED_NAME = "Subskrypcje";

// In the order of the category dialog. The database keeps the older colors as keys (a check in money_categories), so a
// category is shown in the pastel that stands for its key.
export const CATEGORY_COLORS: { key: string; color: string; name: string }[] = [
  { key: "#3f7350", color: "#9dbfa6", name: "zielony" },
  { key: "#6366f1", color: "#9fb1cb", name: "niebieski" },
  { key: "#0e7490", color: "#7fb4c2", name: "morski" },
  { key: "#2643a8", color: "#b2aad3", name: "liliowy" },
  { key: "#7c3aed", color: "#cbb0dd", name: "fioletowy" },
  { key: "#be185d", color: "#dfa9c0", name: "różowy" },
  { key: "#c2410c", color: "#e5a57f", name: "ceglany" },
  { key: "#b45309", color: "#edc39a", name: "pomarańczowy" },
  { key: "#a16207", color: "#dcc68a", name: "złoty" },
  { key: "#4d7c0f", color: "#bccb95", name: "oliwkowy" },
  { key: "#475569", color: "#a3adba", name: "grafitowy" },
  { key: "#71717a", color: "#c4c4c8", name: "szary" },
];
const colorOf = (key: string) => CATEGORY_COLORS.find((c) => c.key === key);
export const categoryColor = (key: string) => colorOf(key)?.color ?? key;
// Colors not used yet come first
export const freeColor = (categories: Category[]) => CATEGORY_COLORS.find(({ key }) => !categories.some((c) => c.color === key))?.key ?? "#475569";
// "Subskrypcje" and "Podróże" are filled by their own screens, so nobody picks them for an expense
export const isPickable = (c: Pick<Category, "system">) => c.system !== "fixed" && c.system !== "trip";

export const CURRENCY_SYMBOLS: Record<string, string> = { PLN: "zł", EUR: "€", USD: "$", GBP: "£" };

export function toCents(v: number): number {
  return Math.round(v * 100);
}

// "−1 234,56" with a non-breaking space, without the currency
export function formatAmount(cents: number, decimals: 0 | 2 = 2): string {
  const n = Math.round(Math.abs(cents) / (decimals === 0 ? 100 : 1));
  const whole = String(decimals === 0 ? n : Math.floor(n / 100)).replace(/\B(?=(\d{3})+$)/g, " ");
  return `${cents < 0 && n > 0 ? "−" : ""}${whole}${decimals === 0 ? "" : `,${String(n % 100).padStart(2, "0")}`}`;
}

export function formatMoney(cents: number, currency: string, decimals: 0 | 2 = 2): string {
  return `${formatAmount(cents, decimals)} ${currency}`;
}

// null = not an amount with at most 2 decimal places
// The largest amount the database takes, in cents
export const MAX_CENTS = 999_999_999;

export function parseAmount(s: string): number | null {
  const m = /^([-−]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(s.replace(/\s/g, ""));
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  if (cents > MAX_CENTS) return null;
  return m[1] ? 0 - cents : cents;
}

export const dayMonth = (date: IsoDate) => formatDatePl(date).slice(0, 5);
export const inDays = (days: number) => (days === 0 ? "dziś" : days === 1 ? "jutro" : `za ${days} dni`);
export const reminderText = (s: Subscription) =>
  !s.remind || s.next === null ? "bez przypomnienia" : `przypomnienie ${s.days === 1 ? "dziś" : dayMonth(addDays(s.next, -1))}`;
export const inMonth = (month: string) => `${month.endsWith("-09") ? "we" : "w"} ${locative(month)}`;
// The same definition as on Today and in Ctrl K, but not further than 30 days
const soonestRenewal = (d: MoneyData) => {
  const next = subsTotals(d.subs.subs).next;
  return next !== null && next.next !== null && next.days !== null && next.days <= 30 ? { ...next, next: next.next, days: next.days } : null;
};

export function subsKpis(d: MoneyData): Kpi[] {
  const money = (cents: number, dec?: 0 | 2) => formatMoney(cents, d.currency, dec);
  const month = d.today.slice(0, 7);
  const monthText = inMonth(month);
  const monthIndex = Number(month.slice(5)) - 1;
  const end = monthBounds(month).to;
  const totals = subsTotals(d.subs.subs);
  const active = d.subs.subs.filter((x) => x.active);
  const paused = d.subs.subs.filter((x) => !x.active);
  const monthlySum = active.filter((x) => x.cycle === "month").reduce((a, x) => a + (x.price ?? 0), 0);
  const yearlySum = active.filter((x) => x.cycle === "year").reduce((a, x) => a + (x.price ?? 0), 0);
  // Added this month; price changes and pauses are not tracked
  const perMonth = (x: (typeof active)[number]) => (x.price ?? 0) / (x.cycle === "year" ? 12 : 1);
  const added = active.filter((x) => x.price !== null && x.createdOn.startsWith(month)).sort((a, b) => perMonth(b) - perMonth(a));
  // From tomorrow, because today's renewal is already among the paid ones
  const dueRenewals = renewalsBetween(d.subs.subs, addDays(d.today, 1), end);
  const due = dueRenewals.reduce((a, o) => a + (o.sub.price ?? 0), 0);
  const nx = soonestRenewal(d);
  // The profile setting alone hides renewals only in the calendar, and a switched-off field switches off notifications
  // too
  const noReminders = subscriptionFields(d.subs.fields).renewalField?.config.show_in_calendar === false;
  const today = d.todayRenewals ? " Na ekranie Dziś są w przycisku „Odnowienia” dzień przed płatnością i w jej dniu." : "";
  return [
    {
      name: "Koszt miesięczny",
      value: money(totals.monthly),
      text: plPlural(active.length, "aktywna subskrypcja", "aktywne subskrypcje", "aktywnych subskrypcji"),
      tip: {
        rows: [
          ["Aktywne miesięczne", money(monthlySum)],
          ["Roczne rozłożone na 12", money(yearlySum / 12)],
          ...(added.length > 0
            ? [[`Od ${MONTHS_GENITIVE[(monthIndex + 11) % 12]}`, `+${money(added.reduce((a, x) => a + perMonth(x), 0), 0)} · ${added[0].name}`] as [string, string]]
            : []),
          ...(paused.length > 0 ? [["Wstrzymane", paused.map((x) => x.name).join(", ")] as [string, string]] : []),
        ],
        note: "Wstrzymane się nie liczą.",
      },
    },
    {
      name: "Koszt roczny",
      value: money(totals.yearly, 0),
      text: "przy obecnych cenach",
      tip: { rows: [["W tym płatne raz w roku", money(yearlySum)]], note: "Miesięczne razy 12 plus pełne ceny rocznych subskrypcji." },
    },
    {
      name: `Do zapłaty ${monthText}`,
      value: money(due),
      text: `${dueRenewals.length > 0 ? plPlural(dueRenewals.length, "odnowienie", "odnowienia", "odnowień") : "nic więcej"} do ${dayMonth(end)}`,
      tip: {
        rows: [
          ...dueRenewals.map((o): [string, string] => [o.sub.name, dayMonth(o.date)]),
          ["Już zapłacone", money(d.paidThisMonth)],
          [`Razem ${monthText}`, money(d.paidThisMonth + due)],
        ],
        note: "Kwota z odnowień do końca miesiąca.",
      },
    },
    {
      name: "Następne odnowienie",
      value: nx?.name ?? "—",
      text: nx ? `${inDays(nx.days)}, ${money(nx.price ?? 0)}` : "brak w 30 dniach",
      tip: {
        // The full name, because the tile may shorten it
        rows: nx ? [["Subskrypcja", nx.name], ["Termin", dayMonth(nx.next)], ["Kalendarz", noReminders ? "bez przypomnienia" : reminderText(nx)]] : [],
        note:
          nx && !nx.remind
            ? "Ta subskrypcja jest ukryta w Kalendarzu, więc nie ma też przypomnienia ani miejsca w „Odnowieniach” na Dziś."
            : noReminders
              ? `Odnowienia są ukryte w Kalendarzu i nie mają przypomnień.${today}`
              : `${d.showRenewals ? "W Kalendarzu widać je w dniu płatności." : "Odnowienia są ukryte w Kalendarzu."} Przypomnienie pojawia się dzień wcześniej.${today}`,
      },
    },
  ];
}

export const previousMonth = (month: string) => addDays(`${month}-01`, -1).slice(0, 7);
export const nextMonth = (month: string) => addDays(monthBounds(month).to, 1).slice(0, 7);
export const expensesText = (n: number) => plPlural(n, "wydatek", "wydatki", "wydatków");
export const renewalsText = (n: number) => plPlural(n, "odnowienie", "odnowienia", "odnowień");

const sumOf = (list: { amount: number }[]) => list.reduce((a, x) => a + x.amount, 0);

export type MonthStats = {
  past: boolean;
  // of the month until which the days count; in a past month its last day
  day: number;
  days: number;
  spent: number;
  // the three parts of spent
  ordinary: number;
  ordinaryCount: number;
  fixed: number;
  trips: number;
  tripList: { title: string; amount: number }[];
  // ordinary expenses of the month before, until the same day; the whole month when a past one is viewed
  ordinaryBefore: number;
  // the last day of that comparison
  comparedTo: IsoDate;
  // from the highest amount
  byCategory: { category: Category; spent: number; n: number; before: number }[];
};

export function monthStats(d: MonthData): MonthStats {
  const past = d.month < d.today.slice(0, 7);
  const days = Number(monthBounds(d.month).to.slice(8));
  const day = past ? days : Number(d.today.slice(8));
  const special = new Map(d.categories.filter((c) => !isPickable(c)).map((c) => [c.id, c.system]));
  const partOf = (list: Expense[], part: "fixed" | "trip" | undefined) => list.filter((e) => special.get(e.categoryId ?? "") === part);
  const trips = partOf(d.expenses, "trip");
  const ordinary = partOf(d.expenses, undefined);
  const before = monthBounds(previousMonth(d.month));
  // On the 31st a shorter month is compared whole
  const sameDay = `${before.to.slice(0, 8)}${String(Math.min(day, Number(before.to.slice(8)))).padStart(2, "0")}`;
  const comparedTo = past ? before.to : sameDay;
  return {
    past,
    day,
    days,
    spent: sumOf(d.expenses),
    ordinary: sumOf(ordinary),
    ordinaryCount: ordinary.length,
    fixed: sumOf(partOf(d.expenses, "fixed")),
    trips: sumOf(trips),
    tripList: [...new Set(trips.map((e) => e.trip?.title ?? "Bez wyjazdu"))].map((title) => ({ title, amount: sumOf(trips.filter((e) => (e.trip?.title ?? "Bez wyjazdu") === title)) })),
    ordinaryBefore: sumOf(partOf(d.previous, undefined).filter((e) => e.date <= comparedTo)),
    comparedTo,
    byCategory: d.categories
      .map((category) => {
        const own = d.expenses.filter((e) => e.categoryId === category.id);
        return { category, spent: sumOf(own), n: own.length, before: sumOf(d.previous.filter((e) => e.categoryId === category.id)) };
      })
      .sort((a, b) => b.spent - a.spent),
  };
}

// From tomorrow, because today's renewal is already among the expenses
export const renewalsLeft = (d: MonthData) => (d.month < d.today.slice(0, 7) ? [] : renewalsBetween(d.subs.subs, addDays(d.today, 1), monthBounds(d.month).to));

export function monthKpis(d: MonthData, s: MonthStats): Kpi[] {
  const money = (cents: number, dec?: 0 | 2) => formatMoney(cents, d.currency, dec);
  const perDay = money(s.ordinary / s.day, 0);
  const left = renewalsLeft(d);
  const renewals = s.byCategory.find((c) => c.category.system === "fixed")?.n ?? 0;
  const change = s.ordinaryBefore > 0 ? Math.round((s.ordinary / s.ordinaryBefore - 1) * 100) : 0;
  const compared = s.past ? inMonth(s.comparedTo.slice(0, 7)) : `do ${Number(s.comparedTo.slice(8))} ${MONTHS_GENITIVE[Number(s.comparedTo.slice(5, 7)) - 1]}`;
  return [
    {
      name: `Wydane ${inMonth(d.month)}`,
      value: money(s.spent),
      text: s.past ? expensesText(d.expenses.length) : `przez ${plPlural(s.day, "dzień", "dni", "dni")}`,
      tip: { rows: [["Zwykłe wydatki", money(s.ordinary)], ["Subskrypcje", money(s.fixed)], ["Podróże", money(s.trips)]], note: "Każda kwota liczy się raz." },
    },
    {
      name: "Zwykłe wydatki",
      value: money(s.ordinary),
      text: s.ordinaryBefore <= 0 ? `ok. ${perDay} dziennie` : change === 0 ? `tyle samo co ${compared}` : `${Math.abs(change)}% ${change > 0 ? "więcej" : "mniej"} niż ${compared}`,
      tip: {
        rows: [...(s.ordinaryBefore > 0 ? [["Wcześniej", money(s.ordinaryBefore)] as [string, string]] : []), ["Dziennie, około", perDay], ["Wydatków", String(s.ordinaryCount)]],
        note: "Wszystko poza subskrypcjami i podróżami.",
      },
    },
    {
      name: "Subskrypcje",
      value: money(s.fixed),
      text: left.length > 0 ? `jeszcze ${money(left.reduce((a, o) => a + (o.sub.price ?? 0), 0))} do ${dayMonth(monthBounds(d.month).to)}` : renewalsText(renewals),
      tip: { rows: left.map((o): [string, string] => [`${o.sub.name}, ${dayMonth(o.date)}`, money(o.sub.price ?? 0)]), note: "Odnowienie dopisuje się samo w dniu płatności." },
    },
    {
      name: "Podróże",
      value: money(s.trips),
      text: s.tripList.length > 0 ? s.tripList.map((t) => t.title).join(", ") : "bez wydatków z wyjazdów",
      tip: { rows: s.tripList.map((t): [string, string] => [t.title, money(t.amount)]), note: "Zapłacone rezerwacje, punkty planu i wydatki wyjazdu, w dniu zapłaty." },
    },
  ];
}

export const monthTitle = (month: string) => monthNameOf(`${month}-01`);
