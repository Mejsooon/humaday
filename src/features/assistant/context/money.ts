import { addDays } from "@/features/calendar/view-range";
import { formatMoney, inMonth, type MoneyData } from "@/features/money/model";
import { renewalsBetween, subsTotals } from "@/features/money/subscriptions";
import { plPlural } from "@/features/sport/model";
import { monthBounds } from "@/features/today/model";
import { sourceContext, type SourceContext } from "./facts";

// Only sums: the list with names comes from the actions of the module
export function moneyContext(d: MoneyData): SourceContext {
  const money = (cents: number) => formatMoney(cents, d.currency, cents % 100 ? 2 : 0);
  const month = d.today.slice(0, 7);
  const subs = subsTotals(d.subs.subs);
  const active = plPlural(subs.active, "aktywna", "aktywne", "aktywnych");
  // From tomorrow, because today's renewal is already among the paid ones
  const due = renewalsBetween(d.subs.subs, addDays(d.today, 1), monthBounds(month).to);
  return sourceContext("money", active, [
    `Subskrypcje: ${active}, razem ${money(subs.monthly)} miesięcznie (roczne rozłożone na 12 miesięcy) i ${money(subs.yearly)} rocznie.`,
    `Odnowienia ${inMonth(month)}: zapłacone ${money(d.paidThisMonth)}, do końca miesiąca jeszcze ${money(due.reduce((sum, { sub }) => sum + (sub.price ?? 0), 0))}.`,
  ]);
}
