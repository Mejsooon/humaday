// Test data from the CMMoneySubs and CMMoney mockups (today = 17.11.2026)
import type { PageField } from "@/features/pages/fields";
import { CATEGORY_COLORS, type Category, type Expense, type MoneyData, type MonthData } from "./model";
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

const system = { fixed: "fixed", trip: "trip", other: "other" } as Record<string, Category["system"]>;
export const CATEGORIES: Category[] = (
  [
    ["food", "Jedzenie i zakupy", "#9dbfa6"],
    ["home", "Dom i kosmetyki", "#bccb95"],
    ["transport", "Transport", "#b2aad3"],
    ["fun", "Rozrywka", "#edc39a"],
    ["sport", "Sport i zdrowie", "#e5a57f"],
    ["study", "Studia", "#9fb1cb"],
    ["fixed", "Subskrypcje", "#dcc68a"],
    ["trip", "Podróże", "#7fb4c2"],
    ["other", "Inne", "#c4c4c8"],
  ] as const
).map(([id, name, shown]) => ({ id, name, color: CATEGORY_COLORS.find((c) => c.color === shown)!.key, system: system[id] ?? null }));

// SEED and FIX from the CMMoney mockup: day, description, category, amount, trip
type Seed = [day: number, description: string, categoryId: string, amount: number, trip?: string];
const RENEWALS: Seed[] = [[1, "Siłownia — karnet", "fixed", 129], [2, "Spotify", "fixed", 23.99], [5, "Microsoft 365", "fixed", 99], [8, "Canva Pro", "fixed", 40], [12, "Google One 2 TB", "fixed", 46.99], [15, "iCloud+", "fixed", 4.99]];
const NOVEMBER: Seed[] = [
  [17, "Biedronka", "food", 86.4], [16, "Kino, Diuna", "fun", 38], [14, "Lidl", "food", 142.7], [12, "Pizza ze znajomymi", "fun", 58], [11, "Bilet miesięczny MPK", "transport", 99], [8, "Książka do matematyki", "study", 64], [6, "Orlen", "transport", 83],
  [5, "Żabka", "food", 24.5], [3, "Biedronka", "food", 118.3], [2, "Escape room", "fun", 70], [16, "Karta SIM", "trip", 39, "Lizbona"], [14, "Lot WAW ⇄ LIS · TAP", "trip", 1380, "Lizbona"], [14, "Casa Alfama, zaliczka", "trip", 300, "Lizbona"], [14, "Ubezpieczenie podróżne", "trip", 50, "Lizbona"],
];
const OCTOBER: Seed[] = [
  [30, "Biedronka", "food", 112.3], [31, "Halloween, przebranie", "fun", 65], [24, "Koncert", "fun", 120], [23, "Lidl", "food", 143.5], [20, "Orlen", "transport", 91], [17, "Biedronka", "food", 98.9], [14, "Buty do biegania, dopłata", "sport", 139], [13, "Żabka", "food", 31.4],
  [12, "Środki czystości", "home", 46.2], [10, "Kino", "fun", 42], [9, "Lidl", "food", 156.2], [11, "Gdańsk, jedzenie i wstępy", "trip", 240, "Gdańsk"], [5, "Pociąg i hostel, Gdańsk", "trip", 620, "Gdańsk"], [6, "Bilet miesięczny MPK", "transport", 99], [5, "Skrypty na studia", "study", 58], [3, "Biedronka", "food", 124.6],
];
const expenses = (month: string, seeds: Seed[]): Expense[] =>
  seeds
    .map(([day, description, categoryId, amount, trip], i): Expense => ({
      id: `${month}-${i}`,
      date: `${month}-${String(day).padStart(2, "0")}`,
      description,
      amount: Math.round(amount * 100),
      categoryId,
      source: categoryId === "fixed" ? "renewal" : trip ? "trip" : "own",
      trip: trip ? { id: trip, title: trip } : null,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
const PREVIOUS = expenses("2026-10", [...OCTOBER, ...RENEWALS, [18, "Netflix", "fixed", 43], [24, "YouTube Premium", "fixed", 29.99]]);

export function monthData(o: Partial<MonthData> = {}): MonthData {
  const current = expenses("2026-11", [...NOVEMBER, ...RENEWALS]);
  const counts: Record<string, number> = {};
  for (const e of [...current, ...PREVIOUS]) counts[e.categoryId!] = (counts[e.categoryId!] ?? 0) + 1;
  return { ...moneyData(), month: "2026-11", firstMonth: "2026-10", categories: CATEGORIES, expenses: current, previous: PREVIOUS, counts, ...o };
}
export const octoberData = () => monthData({ month: "2026-10", expenses: PREVIOUS, previous: [] });
