import { addDays } from "@/features/calendar/view-range";
import { formatMoney, inMonth, monthStats, previousMonth, type MonthData } from "@/features/money/model";
import { renewalsBetween, subsTotals } from "@/features/money/subscriptions";
import { plPlural } from "@/features/sport/model";
import { monthBounds } from "@/features/today/model";
import { clean, day, percent, sourceContext, type SourceContext } from "./facts";

// Only sums: the list with names comes from the actions of the module. Always the current month.
export function moneyContext(d: MonthData): SourceContext {
  const money = (cents: number) => formatMoney(cents, d.currency, cents % 100 ? 2 : 0);
  const month = d.month;
  const s = monthStats(d);
  const before = previousMonth(month);
  const spentBefore = d.previous.reduce((sum, e) => sum + e.amount, 0);
  const rows = s.byCategory.filter((c) => c.n > 0);
  const subs = subsTotals(d.subs.subs);
  const active = plPlural(subs.active, "aktywna", "aktywne", "aktywnych");
  // From tomorrow, because today's renewal is already among the paid ones
  const due = renewalsBetween(d.subs.subs, addDays(d.today, 1), monthBounds(month).to);
  return sourceContext("money", plPlural(rows.length, "kategoria", "kategorie", "kategorii"), [
    `Wydane ${inMonth(month)} (${day(`${month}-01`)}–${day(d.today)}), razem z subskrypcjami i wyjazdami: ${money(s.spent)}.`,
    before < d.firstMonth ? `Brak zapisanych wydatków ${inMonth(before)}.` : `Wydane ${inMonth(before)} (cały miesiąc): ${money(spentBefore)}.`,
    ...rows.map(({ category, spent }) => `Kategoria „${clean(category.name)}”: ${money(spent)}${spent > 0 && s.spent > 0 ? ` (${percent(spent, s.spent)}% wydatków)` : ""}.`),
    `Subskrypcje: ${active}, razem ${money(subs.monthly)} miesięcznie (roczne rozłożone na 12 miesięcy) i ${money(subs.yearly)} rocznie.`,
    `Odnowienia ${inMonth(month)}: zapłacone ${money(d.paidThisMonth)}, do końca miesiąca jeszcze ${money(due.reduce((sum, { sub }) => sum + (sub.price ?? 0), 0))}.`,
  ]);
}
