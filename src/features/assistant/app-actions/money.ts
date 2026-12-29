// Expenses, their categories and subscriptions for the agent. Only records, nothing is ever paid.
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { isoDateSchema } from "@/features/calendar/schemas";
import { addDays } from "@/features/calendar/view-range";
import { plain } from "@/features/food/library";
import { addExpense, deleteCategory, saveCategory, updateExpense, type ExpenseInput } from "@/features/money/expense-actions";
import { newestFirst, readCategories, readExpenses, unsavedRenewals } from "@/features/money/load-money";
import { CATEGORY_COLORS, CURRENCY_SYMBOLS, expensesText, formatMoney, freeColor, isPickable, toCents, type Category, type Expense } from "@/features/money/model";
import { addSubscription, deleteSubscription, setSubscriptionActive, undoAddSubscription, updateSubscription, type SubInput } from "@/features/money/subscription-actions";
import { loadSubscriptions, subscriptionFields, type Subscription } from "@/features/money/subscriptions";
import { trashTransaction } from "@/features/settings/trash-actions";
import { dayText, Refusal } from "../changes/planned-change";
import { action, byRef, hasRef, refOf, refSchema, type AppModule, type Env, type Part } from "./core";
import { label, pick } from "./pick";

const date = isoDateSchema;
const word = z.string().trim().min(1).max(200);
const amount = z.number().max(9_999_999);
const link = { href: "/wydatki", label: "Pokaż w Wydatkach" };
const subsLink = { href: "/subskrypcje", label: "Pokaż subskrypcje" };
const joined = (parts: (string | false | null | undefined)[], separator = " · ") => parts.filter(Boolean).join(separator);

const COLOR_NAMES = CATEGORY_COLORS.map(({ name }) => name);
// Their ids go into the stored change, which has a size limit
const MAX_MOVED = 300;

// Without loadMoney, which also saves renewals: a plan writes nothing
async function load({ supabase, userId, clock }: Env) {
  const [profile, categories, data] = await Promise.all([
    supabase.from("profiles").select("currency").eq("user_id", userId).maybeSingle(),
    readCategories(supabase, userId),
    // The time zone concerns only createdOn, which is not used here
    loadSubscriptions(supabase, userId, clock.today, "UTC"),
  ]);
  if (profile.error) throw new Error(`Assistant action: currency ${profile.error.code}`);
  const currency = CURRENCY_SYMBOLS[profile.data?.currency ?? "PLN"] ?? "zł";
  const options = data ? (subscriptionFields(data.fields).categoryField?.config.options ?? []) : [];
  return {
    categories,
    subs: data?.subs ?? [],
    kinds: options.map((o) => ({ id: o.id, name: o.label })),
    money: (cents: number) => formatMoney(cents, currency, cents % 100 ? 2 : 0).replace(/\u00a0/g, " "),
  };
}
type Data = Awaited<ReturnType<typeof load>>;

// The starting set comes with the first visit or connection. Before it an undo of a new category would take the whole
// set for its own, and erase "Inne" for good.
const NO_CATEGORIES = "Na tym koncie nie ma jeszcze kategorii wydatków. Poproś tę osobę, żeby raz otworzyła Wydatki w aplikacji: wtedy powstaną. Niczego nie zapisuj.";

const nameIn = (categories: Category[], id: string | null) => {
  const found = categories.find((c) => c.id === id);
  return found ? label(found.name) : "bez kategorii";
};
const expenseText = (e: ExpenseInput, data: Data, today: IsoDate) => joined([data.money(e.amount), nameIn(data.categories, e.categoryId), dayText(e.date as IsoDate, today)]);

async function isOfLiveTrip({ supabase, userId }: Env, tripIds: (string | null)[]): Promise<boolean> {
  const ids = tripIds.filter((id) => id !== null);
  if (ids.length === 0) return false;
  const { data, error } = await supabase.from("trips").select("id").eq("user_id", userId).in("id", ids).is("deleted_at", null);
  if (error) throw new Error(`Assistant action: trips ${error.code}`);
  return data.length > 0;
}

// The names of these four actions are older than this file: changes stored under them can still be undone
const saveTransaction = action({
  signature:
    'save_transaction { id?: "#…", amount?: kwota, np. 24.5, name?: na co, np. nazwa sklepu, date?: "RRRR-MM-DD" (domyślnie dziś), category?: nazwa albo "#…" } zapisuje wydatek, z id poprawia istniejący. Nowy wymaga amount, name i category. Kilka wydatków z jednej wiadomości to kilka akcji w jednym wywołaniu, każda ze swoją datą („wczoraj” to wczorajsza). Gdy żadna kategoria wyraźnie nie pasuje, nie zgaduj: zapytaj albo zaproponuj nową. Odnowień subskrypcji nie wpisuj, zapisują się same, a wydatki z wyjazdu zapisuje moduł Podróże. To tylko zapis, niczego nie płaci',
  schema: z.object({
    id: refSchema.nullish(),
    amount: amount.min(0.01, "Kwota musi być większa od zera.").nullish(),
    name: word.nullish(),
    date: date.nullish(),
    category: word.nullish(),
  }),
  async plan(input, env) {
    const { today } = env.clock;
    const [data, found] = await Promise.all([load(env), input.id ? byRef(env, "money_transactions", input.id, "wydatek") : null]);
    if (data.categories.length === 0) throw new Refusal(NO_CATEGORIES);
    if (found?.kind !== undefined && found.kind !== "expense") throw new Refusal("To nie jest wydatek.");
    if (found?.renewal_date) throw new Refusal("To odnowienie subskrypcji. Cenę i termin zmienia save_subscription.");
    if (found && (await isOfLiveTrip(env, [found.trip_id]))) throw new Refusal("To wydatek z wyjazdu. Zmienia się go w module Podróże.");
    if (found && found.amount < 0) throw new Refusal("Zwrotu po usuniętym wyjeździe nie można zmienić.");
    const before: ExpenseInput | null = found && { amount: toCents(found.amount), date: found.date, description: found.description, categoryId: found.category_id ?? "" };
    const cents = input.amount ? Math.round(input.amount * 100) : before?.amount;
    const description = input.name ?? before?.description;
    if (!cents || !description) throw new Refusal("Nowy wydatek potrzebuje amount i name. Kwoty nie zgaduj, zapytaj o nią.");
    const on = (input.date ?? before?.date ?? today) as IsoDate;
    if (on > today) throw new Refusal("Wydatek nie może mieć daty z przyszłości.");
    const choices = data.categories.filter((c) => isPickable(c) || c.id === before?.categoryId);
    const what = "Nie zgaduj: zapytaj tę osobę albo zaproponuj nową kategorię i po jej zgodzie najpierw dodaj ją przez save_category w osobnym wywołaniu act. Kategorie";
    if (!input.category && !before?.categoryId) throw new Refusal(`Podaj category. ${what}: ${choices.map((c) => `„${label(c.name)}”`).join(", ")}.`);
    const categoryId = input.category ? pick(choices, input.category, what, label).id : before!.categoryId;
    const expense: ExpenseInput = { amount: cents, date: on, description, categoryId };
    return {
      input: { id: found?.id ?? null, expense },
      name: label(description),
      before: before ? joined([before.description !== description && label(before.description), expenseText(before, data, today)]) : "",
      after: expenseText(expense, data, today),
      title: before ? "Wydatek zmieniony" : "Wydatek dodany",
      openTitle: before ? "Zmienić wydatek?" : "Dodać wydatek?",
      link,
    };
  },
  scope: ({ id }, made) => [{ table: "money_transactions", column: "id", values: [id ?? made] }],
  run: ({ id, expense }) => (id === null ? addExpense(expense) : updateExpense(id, expense)),
});

const deleteTransaction = action({
  signature: 'delete_transaction { ids: ["#…"] } usuwa wydatki (najwyżej 50 naraz)',
  schema: z.object({ ids: z.array(refSchema).min(1).max(50) }),
  isRemoval: true,
  async plan({ ids }, env) {
    const [data, rows] = await Promise.all([load(env), Promise.all([...new Set(ids)].map((id) => byRef(env, "money_transactions", id, "wydatek")))]);
    if (rows.some((r) => r.kind !== "expense")) throw new Refusal("To nie jest wydatek.");
    // The trash does not show them
    if (rows.some((r) => r.renewal_date)) throw new Refusal("To odnowienie subskrypcji. Usuwa się je w aplikacji, w Wydatkach.");
    if (await isOfLiveTrip(env, rows.map((r) => r.trip_id))) throw new Refusal("Wydatek z wyjazdu usuwa się w module Podróże.");
    const nameOf = (r: (typeof rows)[number]) => (r.description ? label(r.description) : "Wydatek");
    const isOne = rows.length === 1;
    return {
      input: { ids: rows.map((r) => r.id) },
      name: isOne ? nameOf(rows[0]) : expensesText(rows.length),
      before: rows.map((r) => `${isOne ? "" : `${nameOf(r)} `}${data.money(toCents(r.amount))}, ${dayText(r.date, env.clock.today)}`).join("; "),
      title: isOne ? "Wydatek usunięty" : "Wydatki usunięte",
      openTitle: isOne ? "Usunąć wydatek?" : "Usunąć wydatki?",
      link,
    };
  },
  scope: ({ ids }) => [{ table: "money_transactions", column: "id", values: ids }],
  // The rows go back by themselves when one of them fails
  async run({ ids }) {
    for (const id of ids) {
      const result = await trashTransaction(id);
      if (!result.ok) return result;
    }
    return { ok: true };
  },
});

const saveCategoryAction = action({
  signature: `save_category { id?: "#…", name?: tekst, color?: ${COLOR_NAMES.join("|")} } dodaje kategorię wydatków albo zmienia istniejącą. Nową dodaj dopiero, gdy ta osoba się na nią zgodzi`,
  schema: z.object({ id: refSchema.nullish(), name: z.string().trim().min(1).max(40).nullish(), color: z.enum(COLOR_NAMES).nullish() }),
  async plan(input, env) {
    const { categories } = await load(env);
    if (categories.length === 0) throw new Refusal(NO_CATEGORIES);
    const found = input.id ? categories.find((c) => hasRef(c.id, input.id!)) : undefined;
    if (input.id && !found) throw new Refusal(`Nie ma takiej kategorii: ${input.id}.`);
    const name = input.name ?? found?.name;
    if (!name) throw new Refusal("Nowa kategoria potrzebuje name.");
    if (found?.system && name !== found.name) throw new Refusal(`Nazwy kategorii „${label(found.name)}” nie można zmienić.`);
    if (categories.some((c) => c.id !== found?.id && plain(c.name) === plain(name))) throw new Refusal(`Kategoria „${label(name)}” już jest.`);
    const color = CATEGORY_COLORS.find((c) => c.name === input.color)?.key ?? found?.color ?? freeColor(categories);
    return {
      input: { id: found?.id ?? null, name, color },
      name: label(name),
      before: found && found.name !== name ? label(found.name) : "",
      after: input.color ? `kolor ${input.color}` : "",
      title: found ? "Kategoria zmieniona" : "Kategoria dodana",
      openTitle: found ? "Zmienić kategorię?" : "Dodać kategorię?",
      link,
    };
  },
  scope: ({ id }, made) => [
    { table: "money_categories", column: "id", values: [id ?? made] },
    // A new one takes the place of "Inne", which moves by one
    ...(id === null ? [{ table: "money_categories", column: "system_key", values: ["other"] } satisfies Part] : []),
    // The database function writes a limit as well
    { table: "money_limits", column: "category_id", values: [id ?? made], key: ["category_id", "month"] },
  ],
  run: ({ id, ...c }) => saveCategory({ ...c, ...(id !== null && { id }) }),
});

const deleteCategoryAction = action({
  signature: 'delete_category { id: "#…", to: nazwa albo "#…" kategorii, do której przejdą wydatki } usuwa kategorię wydatków',
  schema: z.object({ id: refSchema, to: word }),
  isRemoval: true,
  async plan({ id, to }, env) {
    const { categories } = await load(env);
    const found = categories.find((c) => hasRef(c.id, id));
    if (!found) throw new Refusal(`Nie ma takiej kategorii: ${id}.`);
    if (found.system) throw new Refusal(`Kategorii „${label(found.name)}” nie można usunąć.`);
    const target = pick(categories.filter((c) => c.id !== found.id && isPickable(c)), to, "Wydatki mogą przejść do kategorii", label);
    // Expenses in the trash move too
    const { data: moved, error } = await env.supabase.from("money_transactions").select("id").eq("user_id", env.userId).eq("category_id", found.id).limit(MAX_MOVED + 1);
    if (error) throw new Error(`Assistant action: transactions ${error.code}`);
    if (moved.length > MAX_MOVED) throw new Refusal("Ta kategoria ma za dużo wydatków. Usuwa się ją w aplikacji, w Wydatkach.");
    return {
      input: { id: found.id, to: target.id, moved: moved.map((t) => t.id) },
      name: label(found.name),
      before: moved.length > 0 ? expensesText(moved.length) : "bez wydatków",
      after: moved.length > 0 ? `wydatki przejdą do: ${label(target.name)}` : "",
      title: "Kategoria usunięta",
      openTitle: "Usunąć kategorię?",
      link,
    };
  },
  scope: ({ id, moved }) => [
    { table: "money_categories", column: "id", values: [id] },
    { table: "money_transactions", column: "id", values: moved },
  ],
  run: ({ id, to }) => deleteCategory(id, to),
});

function subWith(subs: Subscription[], ref: string): Subscription {
  const found = subs.find((s) => hasRef(s.rowId, ref));
  if (!found) throw new Refusal(`Nie ma takiej subskrypcji: ${ref}. Numery są w wyniku read.`);
  return found;
}
const CYCLE = { month: "co miesiąc", year: "co rok" };
const subText = (s: Pick<Subscription, "price" | "cycle" | "next" | "active">, data: Data) =>
  joined([s.price === null ? "bez ceny" : `${data.money(s.price)} ${CYCLE[s.cycle]}`, s.next && `odnowienie ${s.next}`, !s.active && "wstrzymana"], ", ");
const subParts = (id: string | undefined): Part[] => [
  { table: "page_rows", column: "id", values: [id] },
  { table: "money_subscriptions", column: "row_id", values: [id], key: ["row_id"] },
];

const saveSubscription = action({
  signature:
    'save_subscription { id?: "#…", name?: tekst, price?: kwota, cycle?: month|year (domyślnie month), next?: "RRRR-MM-DD" (najbliższe odnowienie, od jutra), kind?: rodzaj, np. "Rozrywka", remind?: true|false, active?: true|false (false = wstrzymana) } dodaje subskrypcję albo zmienia istniejącą. Nowa wymaga name, price i next. Odnowienia zapisują się same',
  schema: z.object({
    id: refSchema.nullish(),
    name: word.nullish(),
    price: amount.min(0.01, "Cena musi być większa od zera.").nullish(),
    cycle: z.enum(["month", "year"]).nullish(),
    next: date.nullish(),
    kind: word.nullish(),
    remind: z.boolean().nullish(),
    active: z.boolean().nullish(),
  }),
  async plan(input, env) {
    const data = await load(env);
    const { kinds } = data;
    const found = input.id ? subWith(data.subs, input.id) : null;
    const name = input.name ?? found?.name;
    const price = input.price ? Math.round(input.price * 100) : (found?.price ?? null);
    const next = (input.next ?? found?.next ?? null) as IsoDate | null;
    const cycle = input.cycle ?? found?.cycle ?? "month";
    const isActive = input.active ?? found?.active ?? true;
    if (input.next && input.next !== found?.next && input.next <= env.clock.today) throw new Refusal("next to data od jutra.");
    const isEdited = [input.name, input.price, input.cycle, input.next, input.kind, input.remind].some((x) => x != null);
    let sub: SubInput | null = null;
    if (!found || isEdited) {
      if (!name || price === null || next === null) throw new Refusal("Subskrypcja potrzebuje name, price i next.");
      sub = {
        name, price, cycle, next,
        kindId: input.kind ? pick(kinds, input.kind, "Rodzaje").id : (found?.kind.id ?? null),
        remind: input.remind ?? found?.remind ?? true,
      };
    }
    const active = isActive === (found?.active ?? true) ? null : isActive;
    if (!sub && active === null) throw new Refusal("Tak już jest.");
    return {
      input: { id: found?.rowId ?? null, sub, active },
      name: label(name!),
      before: found ? joined([found.name !== name && label(found.name), subText(found, data)]) : "",
      after: joined([
        subText({ price, cycle, next, active: isActive }, data),
        input.kind && kinds.find((k) => k.id === sub?.kindId)?.name,
        input.remind != null && (input.remind ? "z przypomnieniem" : "bez przypomnienia"),
      ]),
      title: found ? "Subskrypcja zmieniona" : "Subskrypcja dodana",
      openTitle: found ? "Zmienić subskrypcję?" : "Dodać subskrypcję?",
      link: subsLink,
    };
  },
  scope: ({ id }, made) => [
    ...subParts(id ?? made),
    // Renewals of a new one go with it. Those of an old one stay: run() first saves the overdue ones, and an undo would
    // lose them for good.
    ...(id === null ? [{ table: "money_transactions", column: "subscription_row_id", values: [made] } satisfies Part] : []),
  ],
  async run({ id, sub, active }) {
    let rowId = id;
    if (sub) {
      const saved = rowId === null ? await addSubscription(sub) : await updateSubscription(rowId, sub);
      if (!saved.ok) return saved;
      if (rowId === null && "id" in saved) rowId = saved.id ?? null;
    }
    if (rowId === null) return { ok: false };
    if (active !== null) {
      const set = await setSubscriptionActive(rowId, active);
      if (!set.ok) {
        // Of an old one the rows go back by themselves
        if (id === null) await undoAddSubscription(rowId);
        return set;
      }
    }
    return { ok: true, id: rowId };
  },
});

const deleteSubscriptionAction = action({
  signature: 'delete_subscription { id: "#…" } usuwa subskrypcję z aplikacji (trafia do Kosza, dawne wpisy zostają). Nie wypowiada jej u dostawcy',
  schema: z.object({ id: refSchema }),
  isRemoval: true,
  async plan({ id }, env) {
    const data = await load(env);
    const found = subWith(data.subs, id);
    return { input: { id: found.rowId }, name: label(found.name), before: subText(found, data), title: "Subskrypcja usunięta", openTitle: "Usunąć subskrypcję?", link: subsLink };
  },
  scope: ({ id }) => subParts(id),
  run: ({ id }) => deleteSubscription(id),
});

const DAYS_BACK = 14;
const DAYS_FOUND = 366;
const MAX_RECENT = 25;
const MAX_FOUND = 100;

// What a period went on, the biggest category first
function sumsText(expenses: Expense[], data: Data): string {
  const sums = new Map<string, number>();
  for (const e of expenses) sums.set(nameIn(data.categories, e.categoryId), (sums.get(nameIn(data.categories, e.categoryId)) ?? 0) + e.amount);
  const parts = [...sums].sort((a, b) => b[1] - a[1]).map(([name, cents]) => `${name} ${data.money(cents)}`);
  return `Razem ${data.money(expenses.reduce((sum, e) => sum + e.amount, 0))}, ${expensesText(expenses.length)}: ${parts.join(", ")}.`;
}

export const money: AppModule = {
  actions: {
    save_transaction: saveTransaction,
    delete_transaction: deleteTransaction,
    save_category: saveCategoryAction,
    delete_category: deleteCategoryAction,
    save_subscription: saveSubscription,
    delete_subscription: deleteSubscriptionAction,
  },
  // from and to: of expenses, and of the next renewal
  async list(env, { from, to, name }) {
    const { today } = env.clock;
    const until = to ?? today;
    const isFiltered = Boolean(from || to || name);
    const since = from ?? addDays(until, isFiltered ? -DAYS_FOUND : -DAYS_BACK);
    const [data, saved] = await Promise.all([load(env), readExpenses(env.supabase, env.userId, since, until)]);
    const unsaved = await unsavedRenewals(env.supabase, env.userId, data.subs, data.categories.find((c) => c.system === "fixed")?.id ?? null, since, until < today ? until : today);
    const expenses = newestFirst([...saved, ...unsaved]);
    const mayUseTravel = env.mayUse?.("travel");
    const wanted = plain(name ?? "");
    const line = (e: Expense) =>
      // What a trip was paid for belongs to Travel
      `${e.id ? `${refOf(e.id)} ` : ""}${e.date} wydatek ${e.trip && !mayUseTravel ? "" : `„${label(e.description)}” `}${joined([data.money(e.amount), nameIn(data.categories, e.categoryId), e.source === "renewal" && "odnowienie subskrypcji", e.trip && (mayUseTravel ? `wyjazd „${label(e.trip.title)}”` : "z wyjazdu")], ", ")}`;
    const found = expenses.filter((e) => plain(line(e)).includes(wanted));
    const shown = found.slice(0, isFiltered ? MAX_FOUND : MAX_RECENT).map(line);
    return [
      ...(isFiltered && found.length > 0 ? [sumsText(found, data)] : []),
      ...shown,
      ...(found.length > shown.length ? [`Starszych wydatków nie ma tu dla długości: ${found.length - shown.length}.`] : []),
      ...[
        ...(from || to ? [] : data.categories.map((c) => `${refOf(c.id)} kategoria wydatków „${label(c.name)}”${isPickable(c) ? "" : ", wypełnia się sama"}`)),
        ...data.subs
          .filter((s) => !(from || to) || (s.next !== null && s.next >= (from ?? "") && s.next <= (to ?? "9999")))
          .map((s) => `${refOf(s.rowId)} subskrypcja „${label(s.name)}”: ${joined([subText(s, data), label(s.kind.label), !s.remind && "bez przypomnienia"], ", ")}`),
      ].filter((text) => plain(text).includes(wanted)),
    ];
  },
};
