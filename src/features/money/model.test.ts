import { describe, expect, it } from "vitest";

import type { Kpi } from "@/components/kpi-row";
import { changeExpense, formatMoney, monthKpis, monthStats, parseAmount, subsKpis, type MoneyData } from "./model";
import { readSubscriptions } from "./subscriptions";
import { FIELDS, moneyData, monthData, octoberData, SUB_ROWS, TIME_ZONE } from "./test-data";

const t = (s: string) => s.replace(/ /g, " ");
const cards = (r: Kpi[]) => r.map((x) => t(`${x.name}: ${x.value} | ${x.text}`));
const tipRows = (r: Kpi) => (r.tip?.rows ?? []).map(([k, v]) => t(`${k}: ${v}`));

describe("amounts", () => {
  it("formatMoney: minus, thousands and a non-breaking space", () => {
    expect(formatMoney(-123456, "zł")).toBe("−1 234,56 zł");
    expect(formatMoney(123450, "€", 0)).toBe("1 235 €");
    expect(formatMoney(-40, "zł", 0)).toBe("0 zł");
  });

  it("parseAmount", () => {
    expect(["1 234,5", "1 234,56", "-12.50", "−3", "0", "19,99"].map(parseAmount)).toEqual([123450, 123456, -1250, -300, 0, 1999]);
    expect(["1e3", "", "1,234", "abc", "-", "1.234,56"].map(parseAmount)).toEqual([null, null, null, null, null, null]);
    // More than the database takes
    expect(["9999999,99", "10000000"].map(parseAmount)).toEqual([999_999_999, null]);
  });

  it("changeExpense: data that already has the change does not count it again", () => {
    const d = monthData();
    const expense = d.expenses.find((e) => e.categoryId)!;
    const removed = changeExpense(d, expense, null);
    expect(removed.counts[expense.categoryId!]).toBe(d.counts[expense.categoryId!] - 1);
    expect(changeExpense(removed, expense, null).counts).toEqual(removed.counts);
  });
});

describe("month", () => {
  it("the sum counts every expense once, renewals and trips included", () => {
    const s = monthStats(monthData());
    expect([s.spent, s.ordinary, s.fixed, s.trips]).toEqual([289687, 78390, 34397, 176900]);
    expect(s.ordinary + s.fixed + s.trips).toBe(s.spent);
    expect(s.byCategory.reduce((sum, c) => sum + c.spent, 0)).toBe(s.spent);
    expect(monthStats(octoberData()).spent).toBe(260406);
  });

  it("compares ordinary expenses with the same days of the month before, and a past month with the whole one", () => {
    const s = monthStats(monthData());
    expect(s.comparedTo).toBe("2026-10-17");
    // On the 31st a shorter month is compared whole
    expect(monthStats(monthData({ today: "2026-12-31", month: "2026-12" })).comparedTo).toBe("2026-11-30");
    expect(monthKpis(monthData(), s)).toHaveLength(4);
  });
});

describe("subscription tiles", () => {
  it("four tiles from the mockup, the dropped ones in the tooltips", () => {
    const r = subsKpis(moneyData());
    expect(cards(r)).toEqual([
      "Koszt miesięczny: 517,79 zł | 12 aktywnych subskrypcji",
      "Koszt roczny: 6 214 zł | przy obecnych cenach",
      "Do zapłaty w listopadzie: 72,99 zł | 2 odnowienia do 30.11",
      "Następne odnowienie: Netflix | jutro, 43,00 zł",
    ]);
    expect(tipRows(r[0])).toEqual([
      "Aktywne miesięczne: 416,96 zł",
      "Roczne rozłożone na 12: 100,83 zł",
      "Od października: +40 zł · GitHub Copilot",
      "Wstrzymane: Disney+",
    ]);
    expect(tipRows(r[1])).toEqual(["W tym płatne raz w roku: 1 209,98 zł"]);
    expect(tipRows(r[2])).toEqual([
      "Netflix: 18.11",
      "YouTube Premium: 24.11",
      "Już zapłacone: 343,97 zł",
      "Razem w listopadzie: 416,96 zł",
    ]);
    expect(tipRows(r[3])).toEqual(["Subskrypcja: Netflix", "Termin: 18.11", "Kalendarz: przypomnienie dziś"]);
  });

  it("the tooltip of the next renewal promises only what is switched on", () => {
    const tooltip = (o: Partial<MoneyData>) => {
      return subsKpis(moneyData(o))[3].tip?.note;
    };
    expect(tooltip({})).toBe(
      "W Kalendarzu widać je w dniu płatności. Przypomnienie pojawia się dzień wcześniej. Na ekranie Dziś są w przycisku „Odnowienia” dzień przed płatnością i w jej dniu.",
    );
    expect(tooltip({ showRenewals: false, todayRenewals: false })).toBe("Odnowienia są ukryte w Kalendarzu. Przypomnienie pojawia się dzień wcześniej.");
    // A field switched off in the old menu switches off notifications too
    const fields = FIELDS.map((f) => (f.type === "renewal" ? { ...f, config: { ...f.config, show_in_calendar: false } } : f));
    const hidden = { showRenewals: false, subs: { ...moneyData().subs, fields } };
    expect(tooltip(hidden)).toBe("Odnowienia są ukryte w Kalendarzu i nie mają przypomnień. Na ekranie Dziś są w przycisku „Odnowienia” dzień przed płatnością i w jej dniu.");
    expect(tooltip({ ...hidden, todayRenewals: false })).toBe("Odnowienia są ukryte w Kalendarzu i nie mają przypomnień.");
    expect(tipRows(subsKpis(moneyData(hidden))[3]).at(-1)).toBe("Kalendarz: bez przypomnienia");
    const subs = moneyData().subs.subs.map((x) => ({ ...x, remind: x.name !== "Netflix" }));
    expect(tooltip({ subs: { ...moneyData().subs, subs } })).toMatch(/nie ma też przypomnienia ani miejsca w „Odnowieniach” na Dziś/);
  });

  it("nothing new this month: no \"od października\"; nearest in over 30 days: none", () => {
    const strava = SUB_ROWS.filter((r) => r.values.n === "Strava");
    const d = moneyData({ paidThisMonth: 0, subs: { ...moneyData().subs, subs: readSubscriptions(FIELDS, strava, "2026-11-17", TIME_ZONE) } });
    const r = subsKpis(d);
    expect(tipRows(r[0]).join()).not.toMatch(/Od października|Wstrzymane/);
    expect(cards([r[0], r[2], r[3]])).toEqual([
      "Koszt miesięczny: 20,83 zł | 1 aktywna subskrypcja",
      "Do zapłaty w listopadzie: 0,00 zł | nic więcej do 30.11",
      "Następne odnowienie: — | brak w 30 dniach",
    ]);
    expect(r[2].tip?.note).toBe("Kwota z odnowień do końca miesiąca.");
  });
});
