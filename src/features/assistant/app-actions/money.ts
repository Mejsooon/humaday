// Subscriptions for the agent. Only records, nothing is ever paid.
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { isoDateSchema } from "@/features/calendar/schemas";
import { plain } from "@/features/food/library";
import { CURRENCY_SYMBOLS, formatMoney } from "@/features/money/model";
import { addSubscription, deleteSubscription, setSubscriptionActive, undoAddSubscription, updateSubscription, type SubInput } from "@/features/money/subscription-actions";
import { loadSubscriptions, subscriptionFields, type Subscription } from "@/features/money/subscriptions";
import { Refusal } from "../changes/planned-change";
import { action, hasRef, refOf, refSchema, type AppModule, type Env, type Part } from "./core";
import { label, pick } from "./pick";

const date = isoDateSchema;
const word = z.string().trim().min(1).max(200);
const amount = z.number().max(9_999_999);
const subsLink = { href: "/subskrypcje", label: "Pokaż subskrypcje" };
const joined = (parts: (string | false | null | undefined)[], separator = " · ") => parts.filter(Boolean).join(separator);

// Without loadMoney, which also saves renewals: a plan writes nothing
async function load({ supabase, userId, clock }: Env) {
  const [profile, data] = await Promise.all([
    supabase.from("profiles").select("currency").eq("user_id", userId).maybeSingle(),
    // The time zone concerns only createdOn, which is not used here
    loadSubscriptions(supabase, userId, clock.today, "UTC"),
  ]);
  if (profile.error) throw new Error(`Assistant action: currency ${profile.error.code}`);
  const currency = CURRENCY_SYMBOLS[profile.data?.currency ?? "PLN"] ?? "zł";
  const options = data ? (subscriptionFields(data.fields).categoryField?.config.options ?? []) : [];
  return {
    subs: data?.subs ?? [],
    kinds: options.map((o) => ({ id: o.id, name: o.label })),
    money: (cents: number) => formatMoney(cents, currency, cents % 100 ? 2 : 0).replace(/\u00a0/g, " "),
  };
}
type Data = Awaited<ReturnType<typeof load>>;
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

export const money: AppModule = {
  actions: { save_subscription: saveSubscription, delete_subscription: deleteSubscriptionAction },
  // from and to: of the next renewal
  async list(env, { from, to, name }) {
    const data = await load(env);
    const wanted = plain(name ?? "");
    return data.subs
      .filter((s) => !(from || to) || (s.next !== null && s.next >= (from ?? "") && s.next <= (to ?? "9999")))
      .map((s) => `${refOf(s.rowId)} subskrypcja „${label(s.name)}”: ${joined([subText(s, data), label(s.kind.label), !s.remind && "bez przypomnienia"], ", ")}`)
      .filter((line) => plain(line).includes(wanted));
  },
};
