// Amounts are whole cents; zloty exist only in the database and in finished texts.
import type { Kpi } from "@/components/kpi-row";
import { formatDatePl, type IsoDate } from "@/components/controls/calendar-math";
import { MONTHS_GENITIVE } from "@/features/calendar/pl";
import { addDays } from "@/features/calendar/view-range";
import { plPlural } from "@/features/sport/model";
import { locative } from "@/features/sport/stats-model";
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
export function parseAmount(s: string): number | null {
  const m = /^([-−]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(s.replace(/\s/g, ""));
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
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
