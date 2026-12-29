// Test data from the CMMoneySubs mockup (today = 17.11.2026)
import type { PageField } from "@/features/pages/fields";
import type { MoneyData } from "./model";
import { readSubscriptions, type SubscriptionRow } from "./subscriptions";

export const TODAY = "2026-11-17";
export const TIME_ZONE = "Europe/Warsaw";

export const field = (o: Partial<PageField> & Pick<PageField, "id" | "type" | "name">): PageField => ({ position: 0, isTitle: false, ...o, config: { system: true, ...o.config } });
export const FIELDS: PageField[] = [
  field({ id: "n", type: "text", name: "Nazwa", isTitle: true, config: { empty_label: "Bez nazwy" } }),
  field({ id: "p", type: "recurring", name: "Kwota cykliczna", config: { default_cycle: "month" } }),
  field({ id: "r", type: "renewal", name: "Data odnowienia", config: { cycle_field_id: "p", active_field_id: "a" } }),
  field({
    id: "k",
    type: "select",
    name: "Kategoria",
    config: { options: ["Rozrywka", "Praca", "Chmura", "Zdrowie", "Sport", "Nauka"].map((label) => ({ id: label, label, color: "" })) },
  }),
  field({ id: "a", type: "checkbox", name: "Aktywna" }),
];
export const row = (id: string, values: Record<string, unknown>, o: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
  id,
  values,
  position: 0,
  deletedAt: null,
  createdAt: "2026-10-05T12:00:00+00:00",
  remind: true,
  accountId: null,
  ...o,
});

// BASE from the CMMoneySubs mockup: name, price, cycle, renewal, kind, active. GitHub Copilot was added in November.
export const SUB_ROWS = (
  [
    ["Netflix", 43, "month", "2026-11-18", "Rozrywka", true],
    ["YouTube Premium", 29.99, "month", "2026-11-24", "Rozrywka", true],
    ["iCloud+", 4.99, "month", "2026-12-15", "Chmura", true],
    ["Siłownia — karnet", 129, "month", "2026-12-01", "Zdrowie", true],
    ["Spotify", 23.99, "month", "2026-12-02", "Rozrywka", true],
    ["Claude Pro", 99, "month", "2026-12-05", "Praca", true],
    ["GitHub Copilot", 40, "month", "2026-12-08", "Praca", true],
    ["Google One 2 TB", 46.99, "month", "2026-12-12", "Chmura", true],
    ["Disney+", 37.99, "month", "2027-01-03", "Rozrywka", false],
    ["Strava", 249.99, "year", "2027-02-10", "Sport", true],
    ["Framer Mini", 600, "year", "2027-03-14", "Praca", true],
    ["Duolingo Super", 239.99, "year", "2027-04-20", "Nauka", true],
    ["Domena .photo", 120, "year", "2027-06-09", "Praca", true],
  ] as const
).map(([n, amount, cycle, r, k, a], i) =>
  row(`s${i + 1}`, { n, p: { amount, cycle }, r, k, a }, n === "GitHub Copilot" ? { createdAt: "2026-11-02T12:00:00+00:00" } : {}),
);

export function moneyData(o: Partial<MoneyData> = {}): MoneyData {
  return {
    today: TODAY,
    weekStart: "mon",
    currency: "zł",
    showRenewals: true,
    todayRenewals: true,
    paidThisMonth: 34397,
    subs: { pageId: "page", blockId: "block", hidden: false, fields: FIELDS, rows: SUB_ROWS, subs: readSubscriptions(FIELDS, SUB_ROWS, TODAY, TIME_ZONE) },
    ...o,
  };
}
