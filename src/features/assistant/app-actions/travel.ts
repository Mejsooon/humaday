// Travel for the agent: trips with the plan of their days, bookings, packing list and expenses
import { refreshApp } from "@/lib/refresh-app";
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { isoDateSchema } from "@/features/calendar/schemas";
import { addDays } from "@/features/calendar/view-range";
import { plain } from "@/features/food/library";
import { hhmm, plPlural } from "@/features/sport/model";
import {
  addItem,
  addPlannedExpense,
  addTripExpense,
  createTrip,
  deleteBooking,
  deletePlannedExpense,
  deletePoint,
  deleteTrip,
  deleteTripExpense,
  payPlannedExpense,
  refundBooking,
  restoreSkipped,
  saveBooking,
  savePoint,
  setTravel,
  toggleItem,
  undoCreateTrip,
  updateTrip,
} from "@/features/travel/actions";
import { loadSnapshot, loadTravel } from "@/features/travel/load-travel";
import { locatePlaces, locateStay, type Missing } from "@/features/travel/locate";
import {
  bookingMoney,
  bookingName,
  expenseMoney,
  lostPoints,
  nights,
  otherExpenses,
  pointPaid,
  rangeText,
  skipPreview,
  tripDays,
  tripMoney,
  tripStays,
  TRIP_COLORS,
  type PayForm,
  type TravelData,
  type Trip,
  type TripBooking,
  type TripPoint,
  type TripSummary,
} from "@/features/travel/model";
import { PACK_GROUPS } from "@/features/travel/packing";
import { TRAVELS, type Travel } from "@/features/travel/routes";
import { stayEnd } from "@/features/travel/booking-check";
import { BAD_PAID_DAY, bookingProblem, itemSchema, newTripSchema, pointPaySchema, pointSchema, type BookingInput, type ExpenseInput, type NewTripInput, type PointInput, type PointPayInput } from "@/features/travel/schemas";
import { dayText, Refusal } from "../changes/planned-change";
import { clean, listed } from "../context/facts";
import { label } from "./pick";
import { action, CURRENCY, currencyLine, hasRef, onCard, refOf, refSchema, yesNo, type AppModule, type Env, type Part } from "./core";

const date = isoDateSchema;
const start = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Godzina ma postać GG:MM.");
const end = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "Godzina ma postać GG:MM.");
const amount = z.number().min(0).max(9_999_999);
const minutesOf = (hour: string) => Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3, 5));
const cents = (major: number) => Math.round(major * 100);
const linkTo = (trip: Pick<Trip, "id">) => ({ href: `/podroze/${trip.id}`, label: "Pokaż wyjazd" });
const listLink = { href: "/podroze", label: "Pokaż podróże" };

const load = ({ supabase, userId }: Env) => loadTravel(supabase, userId);
// The rules and messages of the app's own forms
function check<S extends z.ZodType>(schema: S, value: z.input<S>): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Refusal(parsed.error.issues[0].message);
  return parsed.data;
}

function findTrip(data: TravelData, ref: string): TripSummary {
  const found = data.trips.find((t) => hasRef(t.trip.id, ref));
  if (!found) throw new Refusal(`Nie ma takiego wyjazdu: ${ref}. Numery są w wyniku read.`);
  return found;
}
// A part of any trip, together with that trip
function findIn<T extends { id: string }>(data: TravelData, ref: string, partsOf: (t: TripSummary) => T[], what: string): { trip: TripSummary; found: T } {
  for (const trip of data.trips) {
    const found = partsOf(trip).find((x) => hasRef(x.id, ref));
    if (found) return { trip, found };
  }
  throw new Refusal(`Nie ma takiej rzeczy: ${what} ${ref}. Numery są w wyniku read.`);
}

// A failed step ends the rest
type Result = { ok: boolean; message?: string };
async function inOrder(steps: (() => Promise<Result>)[]): Promise<Result> {
  for (const step of steps) {
    const result = await step();
    if (!result.ok) return { ok: false, message: result.message };
  }
  return { ok: true };
}

// Points of the plan ---------------------------------------------------------------------------------------------------

const pointFields = {
  title: z.string().trim().min(1).max(120),
  date,
  start: start.nullish(),
  end: end.nullish(),
  cost: amount.nullish(),
  kind: z.enum(["see", "food", "transit", "air", "bed"]).nullish(),
  place: z.string().trim().min(2).max(120).nullish(),
  in_calendar: z.boolean().nullish(),
};
const newPoint = z.object(pointFields);
const POINT = '{ title, date: "RRRR-MM-DD" dzień wyjazdu, start?: "GG:MM", end?: "GG:MM", cost?: kwota, kind?: see|food|transit|air|bed, place?: nazwa miejsca do znalezienia na mapie, in_calendar?: true|false (wymaga start) }';
const MAX_POINTS = 25;
const NEEDS_START = "Punkt w kalendarzu potrzebuje godziny start.";

function dayOf(trip: Pick<Trip, "start" | "end">, on: string): number {
  const found = tripDays(trip).find((d) => d.date === on);
  if (!found) throw new Refusal(`${on} jest poza wyjazdem (${trip.start} – ${trip.end}).`);
  return found.day;
}

const WHY: Record<Missing, string> = {
  unknown: "nie znaleziono takiej nazwy",
  ambiguous: "jest kilka miejsc o tej nazwie",
  noArea: "nie wiadomo, gdzie jest wyjazd, brakuje kraju",
  noAnswer: "mapa nie odpowiada, spróbuj później",
  notChecked: "za dużo miejsc naraz, spróbuj za kilka minut",
};
type Where = Parameters<typeof locatePlaces>[1];
type OnMap = Pick<PointInput, "place" | "address" | "at"> & { kind?: PointInput["kind"] };
// The names stay as they were asked for, because anybody can write the names on the map, and the model reads these.
// missing: for the card, by the reason
async function putOnMap(places: string[], trip: Where, { userId, searchUntil }: Env): Promise<{ found: OnMap[]; missing: string }> {
  const located = await locatePlaces(userId, trip, places, searchUntil);
  const reasons = (Object.keys(WHY) as Missing[]).flatMap((why) => {
    const names = places.filter((_, i) => { const l = located[i]; return l.at === null && l.why === why; });
    return names.length > 0 ? [`${names.map((n) => clean(n)).join(", ")} (${WHY[why]})`] : [];
  });
  return {
    found: located.map((l, i) => (l.at ? { place: places[i], ...l } : { place: places[i], address: "", at: null })),
    missing: reasons.length > 0 ? `bez znacznika na mapie: ${reasons.join("; ")}` : "",
  };
}

async function toPoints(points: z.infer<typeof newPoint>[], trip: Where & Pick<Trip, "start" | "end">, env: Env): Promise<{ made: PointInput[]; missing: string }> {
  // Everything that can be refused comes before the questions to the map
  const drafts = points.map((p) => {
    if (p.in_calendar && !p.start) throw new Refusal(`${NEEDS_START} Brakuje jej w „${clean(p.title)}”.`);
    return check(pointSchema, {
      id: crypto.randomUUID(),
      day: dayOf(trip, p.date),
      startMin: p.start ? minutesOf(p.start) : null,
      endMin: p.end ? minutesOf(p.end) : null,
      title: p.title,
      cost: cents(p.cost ?? 0),
      inCalendar: p.in_calendar ?? false,
      place: p.place ?? "",
      address: "",
      at: null,
      kind: p.kind ?? "see",
      atStay: false,
    });
  });
  const { found, missing } = await putOnMap(points.flatMap((p) => p.place ?? []), trip, env);
  return { made: drafts.map((d, i) => (d.place ? { ...d, ...found.shift()!, ...(points[i].kind && { kind: points[i].kind! }) } : d)), missing };
}
const TEMPLATE = { city: "miasto", mountain: "góry", beach: "plaża", none: "żadna" };
const POINT_KIND: Record<TripPoint["kind"], string> = { see: "zwiedzanie", food: "jedzenie", transit: "dojazd", air: "lot", bed: "nocleg" };
const TRAVEL: Record<Travel | "auto", string> = { walk: "pieszo", car: "autem", straight: "w linii prostej", auto: "dobierany sam" };
const hoursOf = (p: Pick<TripPoint, "startMin" | "endMin">) => (p.startMin === null ? "" : `${hhmm(p.startMin)}${p.endMin === null ? "" : `–${hhmm(p.endMin)}`}`);
const pointText = (p: Pick<TripPoint, "day" | "startMin" | "endMin" | "cost" | "place">, trip: Pick<Trip, "start">, { today, currency }: TravelData) =>
  [dayText(addDays(trip.start, p.day - 1), today), hoursOf(p), p.place && clean(p.place), p.cost > 0 && tripMoney(p.cost, currency)].filter(Boolean).join(", ");

const newPointText = (p: PointInput, trip: Pick<Trip, "start">, data: TravelData) => `${clean(p.title)} (${[pointText(p, trip, data), p.kind !== "see" && POINT_KIND[p.kind], p.inCalendar && "w kalendarzu"].filter(Boolean).join(", ")})`;

const addPoints = action({
  signature: `add_trip_points { trip: "#…", points: [${POINT}], ${CURRENCY} } dodaje punkty planu do istniejącego wyjazdu. Punkt to miejsce albo zajęcie. Lot, auto i nocleg zapisz przez save_booking, a koszt całej trasy, na przykład paliwo, autostrady i jedzenie, przez add_trip_expense z planned. W nazwach punktów i rezerwacji nie pisz cen, kaucji ani „do kupienia”`,
  schema: z.object({ trip: refSchema, points: z.array(newPoint).min(1).max(MAX_POINTS) }),
  async plan({ trip: ref, points }, env) {
    const data = await load(env);
    const { trip } = findTrip(data, ref);
    const { made, missing } = await toPoints(points, trip, env);
    return {
      input: { tripId: trip.id, points: made },
      name: clean(trip.title),
      after: [made.map((p) => newPointText(p, trip, data)).join("; "), missing].filter(Boolean).join(" · "),
      title: "Plan wyjazdu uzupełniony",
      openTitle: "Dodać do planu wyjazdu?",
      link: linkTo(trip),
    };
  },
  scope: ({ points }) => [{ table: "trip_points", column: "id", values: points.map((p) => p.id) }],
  run: ({ tripId, points }) => inOrder(points.map((p) => () => savePoint(tripId, p))),
});

const NONE = "brak";
const editPoint = action({
  signature:
    `edit_trip_point { id: "#…", title?, date?: "RRRR-MM-DD" przenosi na inny dzień, start?: "GG:MM" albo "brak", end?: "GG:MM" albo "brak", cost?: kwota, planowany koszt, ${CURRENCY}, paid?: kwota zapłacona, która zastępuje planowaną w budżecie (0 cofa zapłatę), paid_on?: "RRRR-MM-DD" (domyślnie dziś), kind?: see|food|transit|air|bed, place?: nazwa miejsca na mapie, at_stay?: true|false (punkt w noclegu), in_calendar?: true|false, travel?: walk|car|straight|auto (dojazd do punktu) } zmienia punkt planu. Gdy wynik akcji albo read mówi, że miejsca nie ma na mapie, powiedz o tym tej osobie i popraw place: pełna nazwa własna, także miejscowa, a gdy jest kilka takich miejsc, „nazwa, miejscowość”`,
  schema: z.object({
    ...pointFields,
    id: refSchema,
    title: pointFields.title.nullish(),
    date: date.nullish(),
    start: start.or(z.literal(NONE)).nullish(),
    end: end.or(z.literal(NONE)).nullish(),
    paid: amount.nullish(),
    paid_on: date.nullish(),
    at_stay: z.boolean().nullish(),
    travel: z.enum([...TRAVELS, "auto"]).nullish(),
  }),
  async plan(input, env) {
    const data = await load(env);
    const { trip: t, found: p } = findIn(data, input.id, (x) => x.points, "punkt planu");
    const { trip } = t;
    const timeOf = (text: string) => (text === NONE ? null : minutesOf(text));
    const startMin = input.start ? timeOf(input.start) : p.startMin;
    if (input.in_calendar && startMin === null) throw new Refusal(NEEDS_START);
    // A new start alone moves the whole point
    const length = p.startMin !== null && p.endMin !== null ? p.endMin - p.startMin : null;
    const moved = startMin !== null && length !== null ? Math.min(1440, startMin + length) : null;
    const endMin = input.end ? timeOf(input.end) : input.start ? moved : p.endMin;
    const atStay = input.at_stay ?? (input.place ? false : p.atStay);
    const onMap = input.place && !atStay ? await putOnMap([input.place], trip, env) : null;
    const located = onMap?.found[0];
    const { place, address, at } = atStay ? { place: "", address: "", at: null } : (located ?? p);
    const next = check(pointSchema, {
      id: p.id,
      day: input.date ? dayOf(trip, input.date) : p.day,
      startMin,
      endMin,
      title: input.title ?? p.title,
      cost: input.cost == null ? p.cost : cents(input.cost),
      inCalendar: input.in_calendar ?? p.inCalendar,
      place,
      address,
      at,
      kind: input.kind ?? located?.kind ?? p.kind,
      atStay,
    });
    const paidSoFar = pointPaid(p.id, t.payments);
    if (input.paid_on && input.paid == null && !paidSoFar) throw new Refusal("paid_on potrzebuje paid: zapłaconej kwoty.");
    // undefined leaves the payment as it is, null takes it back
    let pay: PointPayInput | null | undefined;
    if (input.paid === 0) pay = null;
    else if (input.paid != null || input.paid_on) {
      pay = check(pointPaySchema, { id: crypto.randomUUID(), amount: input.paid == null ? paidSoFar!.amount : cents(input.paid), date: input.paid_on ?? paidSoFar?.date ?? data.today });
      if (pay.date > data.today) throw new Refusal(BAD_PAID_DAY);
    }
    const travel = input.travel ? { to: (input.travel === "auto" ? null : input.travel) as Travel | null } : null;
    return {
      input: { tripId: trip.id, point: next, pay, travel },
      name: clean(p.title),
      before: [pointText(p, trip, data), paidSoFar && `zapłacone ${tripMoney(paidSoFar.amount, data.currency)}`].filter(Boolean).join(" · "),
      after: [next.title !== p.title && clean(next.title), pointText(next, trip, data), next.kind !== p.kind && POINT_KIND[next.kind], next.atStay !== p.atStay && yesNo("w noclegu", next.atStay), next.inCalendar !== p.inCalendar && yesNo("w kalendarzu", next.inCalendar), input.travel && `dojazd ${TRAVEL[input.travel]}`, pay && `zapłacone ${tripMoney(pay.amount, data.currency)}, ${dayText(pay.date, data.today)}`, pay === null && paidSoFar && "bez zapłaty"]
        .concat(onMap?.missing || [])
        .filter(Boolean)
        .join(" · "),
      needsClick: pay === null && paidSoFar !== null,
      title: "Punkt planu zmieniony",
      openTitle: "Zmienić punkt planu?",
      link: linkTo(trip),
    };
  },
  scope: ({ point }) => [
    { table: "trip_points", column: "id", values: [point.id] },
    { table: "money_transactions", column: "point_id", values: [point.id] },
  ],
  run: ({ tripId, point, pay, travel }) => inOrder([() => savePoint(tripId, point, pay), ...(travel ? [() => setTravel(tripId, [point.id], travel.to)] : [])]),
});

const deletePoints = action({
  signature: 'delete_trip_points { ids: ["#…"], payments?: keep|remove (domyślnie keep: zapłaty zostają jako inne wydatki wyjazdu) } usuwa punkty planu jednego wyjazdu',
  schema: z.object({ ids: z.array(refSchema).min(1).max(50), payments: z.enum(["keep", "remove"]).nullish() }),
  isRemoval: true,
  async plan({ ids, payments }, env) {
    const data = await load(env);
    const found = ids.map((ref) => findIn(data, ref, (x) => x.points, "punkt planu"));
    const { trip } = found[0].trip;
    if (found.some((f) => f.trip.trip.id !== trip.id)) throw new Refusal("To punkty z różnych wyjazdów. Usuń je osobnymi akcjami.");
    const unique = [...new Set(found.map((f) => f.found.id))];
    const keep = payments !== "remove";
    const paid = unique.reduce((sum, id) => sum + (pointPaid(id, found[0].trip.payments)?.amount ?? 0), 0);
    return {
      input: { tripId: trip.id, ids: unique, keep },
      name: clean(trip.title),
      before: [listed(found.map((f) => clean(f.found.title)), 12), paid > 0 && `${keep ? "zapłaty zostają" : "razem z zapłatami"}: ${tripMoney(paid, data.currency)}`].filter(Boolean).join(" · "),
      title: found.length > 1 ? "Punkty planu usunięte" : "Punkt planu usunięty",
      openTitle: found.length > 1 ? "Usunąć punkty planu?" : "Usunąć punkt planu?",
      link: linkTo(trip),
    };
  },
  scope: ({ ids, keep }) => [
    { table: "trip_points", column: "id", values: ids },
    { table: "money_transactions", column: "point_id", values: keep ? [] : ids },
  ],
  run: ({ tripId, ids, keep }) => inOrder(ids.map((id) => () => deletePoint(tripId, id, keep))),
});

// Packing --------------------------------------------------------------------------------------------------------------

const newItem = z.object({ title: z.string().trim().min(1).max(80), group: z.enum(PACK_GROUPS) });
const ITEM = `{ title, group: ${PACK_GROUPS.join("|")} }`;
const itemKey = (title: string) => title.trim().toLowerCase();
const toItems = (items: z.infer<typeof newItem>[], known: string[]) => {
  const taken = new Set(known.map(itemKey));
  return items.map(({ title, group }) => {
    if (taken.has(itemKey(title))) throw new Refusal(`„${clean(title)}” jest już na liście.`);
    taken.add(itemKey(title));
    return check(itemSchema, { id: crypto.randomUUID(), grp: group, title });
  });
};
// Names on one list do not repeat, so a name points at one thing
const findItems = (t: TripSummary, names: string[]) =>
  names.map((name) => {
    const found = t.items.find((i) => plain(i.title).trim() === plain(name).trim());
    if (!found) throw new Refusal(`Nie ma na liście: „${clean(name)}”. Są: ${t.items.map((i) => clean(i.title)).join(", ") || "żadne rzeczy"}.`);
    return found;
  });
const itemNames = z.array(z.string().trim().min(1).max(80)).min(1).max(100);

const savePacking = action({
  signature: `save_packing { trip: "#…", add?: [${ITEM}], packed?: [nazwy], not_packed?: [nazwy] } dodaje rzeczy do listy pakowania, odhacza spakowane i cofa odhaczenie. Gotową listę daje template w save_trip`,
  schema: z.object({ trip: refSchema, add: z.array(newItem).max(50).nullish(), packed: itemNames.nullish(), not_packed: itemNames.nullish() }),
  async plan(input, env) {
    const t = findTrip(await load(env), input.trip);
    const add = toItems(input.add ?? [], t.items.map((i) => i.title));
    const packed = findItems(t, input.packed ?? []);
    const unpacked = findItems(t, input.not_packed ?? []);
    if (add.length + packed.length + unpacked.length === 0) throw new Refusal("Podaj add, packed albo not_packed.");
    const part = (label: string, items: { title: string }[]) => items.length > 0 && `${label}: ${listed(items.map((i) => clean(i.title)), 15)}`;
    return {
      input: { tripId: t.trip.id, add, ticks: [...packed.map(({ id }) => ({ id, done: true })), ...unpacked.map(({ id }) => ({ id, done: false }))] },
      name: `${clean(t.trip.title)}, pakowanie`,
      after: [part("dodane", add), part("spakowane", packed), part("do spakowania", unpacked)].filter(Boolean).join(" · "),
      title: "Lista pakowania zmieniona",
      openTitle: "Zmienić listę pakowania?",
      link: linkTo(t.trip),
    };
  },
  scope: ({ tripId }) => [{ table: "trip_items", column: "trip_id", values: [tripId] }],
  run: ({ tripId, add, ticks }) => inOrder([...add.map((i) => () => addItem(tripId, i)), ...ticks.map((i) => () => toggleItem(tripId, i.id, i.done))]),
});

const deletePacking = action({
  signature: 'delete_packing { trip: "#…", items: [nazwy] } usuwa rzeczy z listy pakowania',
  schema: z.object({ trip: refSchema, items: itemNames }),
  isRemoval: true,
  async plan(input, env) {
    const t = findTrip(await load(env), input.trip);
    const items = findItems(t, input.items);
    return { input: { tripId: t.trip.id, ids: items.map((i) => i.id) }, name: `${clean(t.trip.title)}, pakowanie`, before: listed(items.map((i) => clean(i.title)), 15), title: "Rzeczy usunięte z listy", openTitle: "Usunąć z listy pakowania?", link: linkTo(t.trip) };
  },
  scope: ({ tripId }) => [{ table: "trip_items", column: "trip_id", values: [tripId] }],
  // The screen cannot remove a thing yet, so the app has no action for it
  async run({ tripId, ids }, { supabase, userId }) {
    const { error } = await supabase.from("trip_items").delete().in("id", ids).eq("trip_id", tripId).eq("user_id", userId);
    if (!error) refreshApp();
    return { ok: !error };
  },
});

// The trip -------------------------------------------------------------------------------------------------------------

// Names as they are in the calendar, because the database compares whole names
function keptActivities({ schedule }: TravelData, wanted: string[], env: Env): string[] {
  const known = [...new Set([...(env.mayUse?.("calendar") ? schedule.blocks.filter((b) => b.recurrence).map((b) => b.title.trim()) : []), ...(env.mayUse?.("sport") ? schedule.templates.map((t) => t.name.trim()) : [])])];
  return wanted.map((name) => {
    const found = known.find((k) => plain(k) === plain(name).trim());
    if (!found) throw new Refusal(`Nie ma stałego zajęcia „${clean(name)}”. Są: ${known.map((k) => clean(k)).join(", ") || "żadnych w dostępnych modułach"}.`);
    return found;
  });
}

const saveTrip = action({
  signature: `save_trip { id?: "#…", title?: dokąd, country?: kraj (podaj przy zmianie miejsca), start?: "RRRR-MM-DD", end?: "RRRR-MM-DD", budget?: kwota (gdy go nie podano, oszacuj i powiedz o tym), ${CURRENCY}, people?: liczba osób (domyślnie 1), template?: city|mountain|beach|none gotowa lista pakowania, stay?: nazwa noclegu, stay_address?: adres noclegu (ulica i numer; z obu nocleg pokazuje się w planie dnia i na mapie, więc podaj je zawsze, gdy nocleg jest znany, a gdy nie znasz adresu, powiedz o tym), keep?: [nazwy stałych zajęć, które zostają w planie na czas wyjazdu; domyślnie jak w ostatnim wyjeździe], in_calendar?: true|false, points?: [${POINT}], packing?: [${ITEM}], drop_points?: true } bez id tworzy wyjazd razem z planem dni i listą pakowania (wymaga title, start, end i budget), z id zmienia wyjazd, a points i packing dopisuje. Inne stałe bloki i treningi znikają z planu na czas wyjazdu. Strefę czasową aplikacja ustala z miejsca. Zmiana dat przesuwa cały plan dni; drop_points to zgoda na usunięcie punktów ze skróconych dni`,
  schema: z.object({
    id: refSchema.nullish(),
    title: z.string().trim().min(1).max(60).nullish(),
    country: z.string().trim().max(60).nullish(),
    start: date.nullish(),
    end: date.nullish(),
    budget: z.number().min(1).max(100_000).nullish(),
    people: z.number().int().min(1).max(20).nullish(),
    template: z.enum(["city", "mountain", "beach", "none"]).nullish(),
    stay: z.string().trim().max(120).nullish(),
    stay_address: z.string().trim().max(200).nullish(),
    keep: z.array(z.string().trim().min(1).max(200)).max(50).nullish(),
    in_calendar: z.boolean().nullish(),
    points: z.array(newPoint).max(MAX_POINTS).nullish(),
    packing: z.array(newItem).max(50).nullish(),
    drop_points: z.boolean().nullish(),
  }),
  async plan(input, env) {
    const data = await load(env);
    const found = input.id ? findTrip(data, input.id) : null;
    const old = found?.trip;
    const [title, first, last] = [input.title ?? old?.title, input.start ?? old?.start, input.end ?? old?.end];
    const budget = input.budget ? cents(input.budget) : old?.budget;
    if (!title || !first || !last || !budget) throw new Refusal("Nowy wyjazd potrzebuje title, start, end i budget. Budżet, którego nie znasz, oszacuj i powiedz o tym w odpowiedzi.");
    const uses = TRIP_COLORS.map((c) => data.trips.filter((t) => t.trip.color === c.value).length);
    // One-off blocks of these days stay where they are: moving them is a change of the calendar
    const shape = check(newTripSchema, {
      title,
      country: input.country ?? old?.country ?? "",
      start: first,
      end: last,
      people: input.people ?? old?.people ?? 1,
      budget,
      template: input.template ? (input.template === "none" ? null : input.template) : (old?.template ?? null),
      color: (old?.color ?? TRIP_COLORS[uses.indexOf(Math.min(...uses))].value) as NewTripInput["color"],
      inCalendar: input.in_calendar ?? old?.inCalendar ?? true,
      keep: input.keep ? keptActivities(data, input.keep, env) : (old?.keep ?? data.lastKeep),
      oneOff: [],
    });
    const stay = { stay: input.stay ?? old?.stay ?? "", stayAddress: input.stay_address ?? old?.stayAddress ?? "" };
    const dropped = found ? lostPoints(found.points, nights(shape)) : [];
    if (dropped.length > 0 && !input.drop_points) throw new Refusal(`Krótszy wyjazd usunie punkty planu: ${listed(dropped.map((p) => `„${clean(p.title)}”`), 10)}. Zapytaj o zgodę i podaj drop_points: true albo najpierw je przenieś.`);

    const isPlaced = old !== undefined && old.title === title && old.country === shape.country;
    const { made: points, missing } = await toPoints(input.points ?? [], { ...shape, at: isPlaced ? old.at : null, before: old }, env);
    // A new template replaces a part of the list, so what is on it then is checked in run()
    const items = toItems(input.packing ?? [], !found || input.template ? [] : found.items.map((i) => i.title));
    const skipped = skipPreview(data.schedule, { from: shape.start, to: shape.end, today: data.today, keep: shape.keep, ...(found && { bookings: found.bookings, tripId: found.trip.id, restored: found.trip.restored }) }).items.length;
    const text = (t: Pick<Trip, "start" | "end" | "people" | "budget">) => `${rangeText(t.start, t.end, true)} · ${t.people} os. · ${tripMoney(t.budget, data.currency)}`;
    return {
      input: { id: old?.id ?? null, shape, route: old?.route ?? "", stay, dropped: dropped.map((p) => p.id), points, items },
      name: clean(old?.title ?? title),
      before: old ? text(old) : "",
      after: [
        old && old.title !== title && clean(title),
        text(shape),
        shape.country !== (old?.country ?? "") && onCard("kraj", shape.country),
        stay.stay !== (old?.stay ?? "") && onCard("nocleg", stay.stay),
        stay.stayAddress !== (old?.stayAddress ?? "") && onCard("adres noclegu", stay.stayAddress),
        input.stay && !stay.stayAddress && "bez adresu noclegu (nie będzie go na mapie)",
        input.keep && `zostają zajęcia: ${shape.keep.map((k) => clean(k)).join(", ") || "żadne"}`,
        input.template && `lista pakowania: ${TEMPLATE[input.template]}`,
        shape.inCalendar !== (old?.inCalendar ?? true) && yesNo("w kalendarzu", shape.inCalendar),
        points.length > 0 && `plan: ${points.map((p) => newPointText(p, shape, data)).join("; ")}`,
        missing,
        items.length > 0 && `do spakowania: ${items.map((i) => clean(i.title)).join(", ")}`,
        dropped.length > 0 && `usunięte z planu: ${listed(dropped.map((p) => clean(p.title)), 10)}`,
        skipped > 0 && `pominięte w kalendarzu: ${plPlural(skipped, "zajęcie", "zajęcia", "zajęć")}`,
      ].filter(Boolean).join(" · "),
      needsClick: dropped.length > 0 || Boolean(found && input.template && found.items.length > 0),
      title: old ? "Wyjazd zmieniony" : "Wyjazd dodany",
      openTitle: old ? "Zmienić wyjazd?" : "Dodać wyjazd?",
      link: old ? linkTo(old) : listLink,
    };
  },
  // The activities skipped from today (block_exceptions and template_skips with trip_id) are left out: the database sets
  // them again from the row of the trip. Written back as rows they would stop belonging to it (block_exception_taken_over).
  scope: (t, id) =>
    t.id === null
      ? [{ table: "trips", column: "id", values: [id] }, ...(["trip_bookings", "trip_points", "trip_items", "trip_expenses", "money_transactions"] as const).map((table): Part => ({ table, column: "trip_id", values: [id] }))]
      : [
          { table: "trips", column: "id", values: [t.id] },
          { table: "trip_points", column: "id", values: [...t.dropped, ...t.points.map((p) => p.id)] },
          { table: "trip_items", column: "trip_id", values: [t.id] },
        ],
  async run({ id, shape, route, stay, dropped, points, items }, { supabase }) {
    const addParts = async (tripId: string): Promise<Result> => {
      const known = items.length > 0 ? ((await loadSnapshot(supabase, tripId))?.data.items ?? []).map((i) => itemKey(i.title)) : [];
      return inOrder([...points.map((p) => () => savePoint(tripId, p)), ...items.filter((i) => !known.includes(itemKey(i.title))).map((i) => () => addItem(tripId, i))]);
    };
    if (id !== null) {
      const saved = await updateTrip(id, { ...shape, route, ...stay, dropPoints: dropped.length > 0 });
      return saved.ok ? { ...(await addParts(id)), id } : { ok: false, message: saved.message };
    }
    const made = await createTrip(shape);
    if (!made.ok) return made;
    const tripId = made.id!;
    // The form of a new trip has no stay, so this is an edit, with the country and route that the map has just set
    const addStay = async (): Promise<Result> => {
      const trip = (await loadSnapshot(supabase, tripId))?.data.trip;
      return trip ? updateTrip(tripId, { ...shape, country: trip.country, route: trip.route, ...stay, dropPoints: false }) : { ok: false };
    };
    const rest = await inOrder([...(stay.stay || stay.stayAddress ? [addStay] : []), () => addParts(tripId)]);
    if (!rest.ok) await undoCreateTrip(made.undo!);
    return { ...rest, id: tripId };
  },
});

const deleteTripAction = action({
  signature: 'delete_trip { id: "#…" } usuwa wyjazd razem z zapłatami do Kosza, a pominięte stałe zajęcia wracają do planu',
  schema: z.object({ id: refSchema }),
  isRemoval: true,
  async plan({ id }, env) {
    const data = await load(env);
    const { trip, money } = findTrip(data, id);
    // Deleting cuts the skipped activities of past days off from the trip; those from today the database works out itself
    const [blocks, templates] = await Promise.all([
      env.supabase.from("block_exceptions").select("occurrence_date").eq("user_id", env.userId).eq("trip_id", trip.id).lt("occurrence_date", env.clock.today),
      env.supabase.from("template_skips").select("date").eq("user_id", env.userId).eq("trip_id", trip.id).lt("date", env.clock.today),
    ]);
    if (blocks.error || templates.error) throw new Error("Assistant action: skips");
    const skipped = { blocks: [...new Set(blocks.data.map((x) => x.occurrence_date))], templates: [...new Set(templates.data.map((x) => x.date))] };
    return {
      input: { id: trip.id, skipped },
      name: clean(trip.title),
      before: [rangeText(trip.start, trip.end, true), money.paid > 0 && `razem z zapłatami ${tripMoney(money.paid, data.currency)}`].filter(Boolean).join(" · "),
      title: "Wyjazd usunięty",
      openTitle: "Usunąć wyjazd?",
      link: listLink,
    };
  },
  scope: ({ id, skipped }) => [
    { table: "trips", column: "id", values: [id] },
    { table: "money_transactions", column: "trip_id", values: [id] },
    { table: "block_exceptions", column: "occurrence_date", values: skipped.blocks, key: ["block_id", "occurrence_date"] },
    { table: "template_skips", column: "date", values: skipped.templates, key: ["template_id", "date"] },
  ],
  run: ({ id }) => deleteTrip(id),
});

const restoreActivity = action({
  signature: 'restore_on_trip { trip: "#…", date: "RRRR-MM-DD", name: nazwa bloku albo treningu } przywraca jedno stałe zajęcie pominięte w dniu wyjazdu',
  schema: z.object({ trip: refSchema, date, name: z.string().trim().min(1).max(200) }),
  async plan({ trip: ref, date: on, name }, env) {
    const data = await load(env);
    if (on < data.today) throw new Refusal("Minionego dnia nie da się już zmienić.");
    const { trip } = findTrip(data, ref);
    const { blocks, exceptions, templates, skips } = data.schedule;
    const skipped = [
      ...(env.mayUse?.("calendar") ? exceptions : []).filter((x) => x.trip_id === trip.id && x.occurrence_date === on).map((x) => ({ key: `b:${x.block_id}:${on}`, name: blocks.find((b) => b.id === x.block_id)?.title ?? "" })),
      ...(env.mayUse?.("sport") ? skips : []).filter((x) => x.tripId === trip.id && x.date === on).map((x) => ({ key: `t:${x.templateId}:${on}`, name: templates.find((t) => t.id === x.templateId)?.name ?? "" })),
    ];
    const found = skipped.filter((s) => plain(s.name).trim() === plain(name).trim());
    if (found.length > 1) throw new Refusal("Dwa pominięte zajęcia mają tę nazwę. Trzeba je przywrócić ręcznie w Kalendarzu.");
    if (found.length === 0) throw new Refusal(`Tego dnia wyjazd pomija: ${skipped.map((s) => clean(s.name)).join(", ") || "nic z dostępnych modułów"}.`);
    // An overlapping trip would go on skipping it, so the app changes every trip of that day
    const others = data.trips.filter((t) => t.trip.start <= on && t.trip.end >= on && t.trip.id !== trip.id).map((t) => t.trip.id);
    return { input: { trips: [trip.id, ...others], key: found[0].key }, name: clean(found[0].name), before: "pominięte", after: dayText(on, data.today), title: "Zajęcie przywrócone", openTitle: "Przywrócić zajęcie?", link: linkTo(trip) };
  },
  scope: ({ trips }) => [{ table: "trips", column: "id", values: trips }],
  run: ({ trips, key }) => restoreSkipped(trips[0], key),
});

// Bookings and expenses ------------------------------------------------------------------------------------------------

const KIND_LABEL: Record<TripBooking["kind"], string> = { flight: "lot", stay: "nocleg", ticket: "bilet", other: "inne" };
const whenOf = (b: Pick<TripBooking, "kind" | "date" | "startMin" | "date2" | "start2" | "end2">) => {
  const part = (on: IsoDate | null, min: number | null) => on && `${on}${min === null ? "" : ` ${hhmm(min)}`}`;
  return [part(b.date, b.startMin), part(b.date2, b.kind === "stay" ? b.end2 : b.start2)].filter(Boolean).join(b.kind === "stay" ? ", wymeldowanie " : ", powrót ");
};

const saveBookingAction = action({
  signature:
    `save_booking { id?: "#…", trip?: "#…" (dla nowej), kind?: flight|stay|ticket|other, title?: nazwa, details?: tekst, code?: kod rezerwacji, date?: "RRRR-MM-DD", start?: "GG:MM", end?: "GG:MM", address?: nazwa albo adres noclegu z miejscowością (tylko stay; podaj zawsze, gdy nocleg jest znany, bo bez tego nie ma go na mapie ani w trasie dnia), return_date?, return_start?, return_end? (powrót przy flight; przy stay return_date to dzień wymeldowania, a return_end jego godzina), price?: kwota, ${CURRENCY}, per?: person|group (cena za osobę albo za wszystkich), payment?: paid|deposit|due (opłacone, zaliczka, do zapłaty), deposit?: kwota, paid_on?: "RRRR-MM-DD", due_date?: "RRRR-MM-DD" termin zapłaty, gdy jest znany, security_deposit?: kaucja zwrotna, czyli blokada na karcie poza ceną i budżetem (0 usuwa), in_calendar?: true|false } dodaje rezerwację albo zmienia istniejącą. Jeden nocleg na cały wyjazd zapisz też w wyjeździe przez save_trip (stay, stay_address), a przy objeździe każdy nocleg z datami osobno. Gdy wynik akcji albo read mówi, że noclegu nie ma na mapie, powiedz o tym tej osobie i popraw address. Z ceną podaj payment. payment: paid przy istniejącej dopłaca brakującą resztę, a due usuwa zapisane wpłaty`,
  schema: z.object({
    id: refSchema.nullish(),
    trip: refSchema.nullish(),
    kind: z.enum(["flight", "stay", "ticket", "other"]).nullish(),
    title: z.string().trim().min(1).max(120).nullish(),
    details: z.string().trim().max(200).nullish(),
    code: z.string().trim().max(60).nullish(),
    date: date.nullish(),
    start: start.nullish(),
    end: end.nullish(),
    address: z.string().trim().min(2).max(200).nullish(),
    return_date: date.nullish(),
    return_start: start.nullish(),
    return_end: end.nullish(),
    price: amount.nullish(),
    per: z.enum(["person", "group"]).nullish(),
    payment: z.enum(["paid", "deposit", "due"]).nullish(),
    deposit: amount.nullish(),
    paid_on: date.nullish(),
    due_date: date.nullish(),
    security_deposit: amount.nullish(),
    in_calendar: z.boolean().nullish(),
  }),
  async plan(input, env) {
    const data = await load(env);
    const own = input.id ? findIn(data, input.id, (t) => t.bookings, "rezerwacja") : null;
    const old = own?.found;
    const title = input.title ?? old?.title;
    const kind = input.kind ?? old?.kind;
    if (!title || !kind || (!own && !input.trip)) throw new Refusal("Nowa rezerwacja potrzebuje trip, kind i title.");
    const t = own?.trip ?? findTrip(data, input.trip!);
    const { people } = t.trip;
    const price = input.price == null ? (old?.price ?? 0) : cents(input.price);
    const per = input.per ?? old?.per ?? "group";
    const gross = price * (per === "person" ? people : 1);
    const soFar = old && bookingMoney(old, people, t.payments);
    const modeSoFar = soFar && soFar.gross > 0 ? (soFar.left === 0 ? "paid" : soFar.paidIn > 0 ? "deposit" : "due") : null;
    const chosen = input.payment ?? modeSoFar;
    if (gross > 0 && !chosen) throw new Refusal("Podaj payment: paid, deposit albo due. Gdy nie wiesz, zapytaj.");
    const mode: PayForm["mode"] = gross > 0 ? chosen! : "paid";
    const deposit = mode !== "deposit" ? 0 : input.deposit == null ? (soFar?.paidIn ?? 0) : cents(input.deposit);
    // A correction keeps the date of the last payment, as the form suggests
    const isNewPayment = mode !== "due" && (mode === "paid" ? gross : deposit) > (soFar?.paidIn ?? 0);
    const last = isNewPayment ? null : soFar?.last;
    const minute = (value: string | null | undefined, was: number | null | undefined) => (value ? minutesOf(value) : (was ?? null));
    const stayDay = kind === "stay" ? (input.return_date ?? stayEnd(input.date ?? old?.date ?? null, old?.date2 ?? null, t.trip)) : null;
    if (kind === "stay" && input.return_end && !stayDay) throw new Refusal("Godzina wymeldowania potrzebuje dnia: podaj return_date.");
    const back = kind === "flight" ? { date2: input.return_date ?? old?.date2 ?? null, start2: minute(input.return_start, old?.start2), end2: minute(input.return_end, old?.end2) } : { date2: stayDay, start2: null, end2: stayDay ? minute(input.return_end, old?.end2) : null };
    const booking = {
      id: old?.id ?? crypto.randomUUID(),
      kind,
      title,
      price,
      per,
      date: input.date ?? old?.date ?? null,
      startMin: minute(input.start, old?.startMin),
      endMin: minute(input.end, old?.endMin),
      ...back,
      inCalendar: input.in_calendar ?? old?.inCalendar ?? true,
      dueDate: input.due_date ?? old?.dueDate ?? null,
      securityDeposit: input.security_deposit == null ? (old?.securityDeposit ?? 0) : cents(input.security_deposit),
      pay: { mode, date: input.paid_on ?? last?.date ?? data.today, deposit },
    };
    const problem = bookingProblem({ ...booking, details: "", code: "", address: "", at: null }, t.trip, data.today, old?.dueDate, soFar?.refunded);
    if (problem) throw new Refusal(problem.message);
    if (input.address && kind !== "stay") throw new Refusal("address jest tylko przy noclegu (kind: stay).");
    const located = input.address ? await locateStay(env.userId, t.trip, input.address, env.searchUntil) : null;
    // A place that was not found leaves the one saved before
    const place = located?.at ? { address: [input.address!, located.address].filter((x, i) => i === 0 || !x.startsWith(input.address!)).filter(Boolean).join(", ").slice(0, 200), at: located.at } : null;
    const payText = (how: PayForm["mode"], all: number, paid: number, due: IsoDate | null) => {
      const state = how === "paid" ? "opłacone" : `${how === "due" ? "do zapłaty" : `zaliczka ${tripMoney(paid, data.currency)}, reszta`}${due ? ` do ${due}` : ""}`;
      return all > 0 && `${tripMoney(all, data.currency)}, ${state}`;
    };
    return {
      // The code and details of an old booking stay out of the stored change: run() takes them from the database
      input: { tripId: t.trip.id, booking, details: input.details ?? null, code: input.code?.toUpperCase() ?? null, place },
      name: clean(old?.title ?? title),
      before: old && soFar ? [whenOf(old), modeSoFar && payText(modeSoFar, soFar.gross, soFar.paidIn, old.dueDate)].filter(Boolean).join(" · ") : "",
      after: [
        old && old.title !== title && clean(title),
        kind !== old?.kind && KIND_LABEL[kind],
        whenOf(booking),
        input.end && `do ${input.end}`,
        input.return_end && `powrót do ${input.return_end}`,
        payText(mode, gross, deposit, booking.dueDate),
        gross > 0 && input.paid_on && mode !== "due" && `zapłata ${booking.pay.date}`,
        booking.securityDeposit !== (old?.securityDeposit ?? 0) && `kaucja zwrotna ${tripMoney(booking.securityDeposit, data.currency)}`,
        input.code != null && onCard("kod", input.code.toUpperCase()),
        input.details != null && onCard("szczegóły", input.details),
        booking.inCalendar !== (old?.inCalendar ?? true) && yesNo("w kalendarzu", booking.inCalendar),
        place && `miejsce: ${clean(place.address)}`,
        located && !located.at && `bez znacznika na mapie: ${clean(input.address!)} (${WHY[located.why]})`,
      ]
        .filter(Boolean)
        .join(" · "),
      // The payments written down before disappear
      needsClick: Boolean(soFar && soFar.paidIn > 0 && mode !== "paid" && deposit < soFar.paidIn),
      title: old ? "Rezerwacja zmieniona" : "Rezerwacja dodana",
      openTitle: old ? "Zmienić rezerwację?" : "Dodać rezerwację?",
      link: linkTo(t.trip),
    };
  },
  scope: ({ booking }) => [
    { table: "trip_bookings", column: "id", values: [booking.id] },
    { table: "money_transactions", column: "booking_id", values: [booking.id] },
  ],
  async run({ tripId, booking, details, code, place }, { supabase }) {
    const old = (await loadSnapshot(supabase, tripId))?.data.bookings.find((b) => b.id === booking.id);
    return saveBooking(tripId, { ...booking, details: details ?? old?.details ?? "", code: code ?? old?.code ?? "", address: old?.address ?? "", at: old?.at ?? null, ...place } satisfies BookingInput);
  },
});

const deleteBookingAction = action({
  signature: 'delete_booking { id: "#…", payments?: keep|remove (domyślnie keep: zapłaty zostają jako inne wydatki wyjazdu) } usuwa rezerwację do Kosza',
  schema: z.object({ id: refSchema, payments: z.enum(["keep", "remove"]).nullish() }),
  isRemoval: true,
  async plan({ id, payments }, env) {
    const data = await load(env);
    const { trip: t, found: b } = findIn(data, id, (x) => x.bookings, "rezerwacja");
    const { net } = bookingMoney(b, t.trip.people, t.payments);
    const keep = payments !== "remove";
    return {
      input: { tripId: t.trip.id, id: b.id, keep },
      name: clean(b.title),
      before: [whenOf(b), net > 0 && `${keep ? "zapłaty zostają" : "razem z zapłatami"}: ${tripMoney(net, data.currency)}`].filter(Boolean).join(" · "),
      title: "Rezerwacja usunięta",
      openTitle: "Usunąć rezerwację?",
      link: linkTo(t.trip),
    };
  },
  scope: ({ id, keep }) => [
    { table: "trip_bookings", column: "id", values: [id] },
    { table: "money_transactions", column: "booking_id", values: keep ? [] : [id] },
  ],
  run: ({ tripId, id, keep }) => deleteBooking(tripId, id, keep),
});

const refund = action({
  signature: `refund_booking { id: "#…", amount: kwota, ${CURRENCY} } wpisuje zwrot pieniędzy za rezerwację, z dzisiejszą datą`,
  schema: z.object({ id: refSchema, amount: amount.min(0.01) }),
  async plan(input, env) {
    const data = await load(env);
    const { trip: t, found: b } = findIn(data, input.id, (x) => x.bookings, "rezerwacja");
    const { net } = bookingMoney(b, t.trip.people, t.payments);
    const value = cents(input.amount);
    if (value > net) throw new Refusal(`Zwrot nie może być większy niż zapłacona kwota: ${tripMoney(net, data.currency)}.`);
    return {
      input: { tripId: t.trip.id, bookingId: b.id, refund: { id: crypto.randomUUID(), amount: value } },
      name: `${clean(bookingName(b.title))}, zwrot`,
      after: tripMoney(value, data.currency),
      title: "Zwrot zapisany",
      openTitle: "Zapisać zwrot?",
      link: linkTo(t.trip),
    };
  },
  scope: (r) => [{ table: "money_transactions", column: "id", values: [r.refund.id] }],
  run: (r) => refundBooking(r.tripId, r.bookingId, r.refund),
});

const addExpense = action({
  signature: `add_trip_expense { trip: "#…", name: tekst, amount: kwota, ${CURRENCY}, date?: "RRRR-MM-DD" najpóźniej dziś, planned?: true } dodaje wydatek na wyjeździe: zapłacony albo, z planned i bez date, planowany koszt całej trasy, na przykład paliwo, autostrady i jedzenie. Zapłatę planowanego zapisz przez pay_trip_expense. Zapłatę za rezerwację zapisz przez save_booking, a za punkt planu przez edit_trip_point, bo inaczej policzy się dwa razy`,
  schema: z.object({ trip: refSchema, name: z.string().trim().min(1).max(200), amount: amount.min(0.01), date: date.nullish(), planned: z.boolean().nullish() }),
  async plan(input, env) {
    const data = await load(env);
    const { trip } = findTrip(data, input.trip);
    if (input.planned) {
      if (input.date) throw new Refusal("Planowany wydatek nie ma daty. Zapłacony podaj bez planned.");
      const expense = { id: crypto.randomUUID(), description: input.name, amount: cents(input.amount) };
      return {
        input: { tripId: trip.id, planned: true, expense },
        name: clean(input.name),
        after: `${tripMoney(expense.amount, data.currency)} · zaplanowane · ${clean(trip.title)}`,
        title: "Planowany wydatek dodany",
        openTitle: "Dodać planowany wydatek?",
        link: linkTo(trip),
      };
    }
    const on = input.date ?? data.today;
    if (on > data.today) throw new Refusal("Wydatek może mieć datę najpóźniej dziś. Planowany koszt całej trasy podaj z planned, a miejsca jako cost punktu planu.");
    const value = cents(input.amount);
    return {
      input: { tripId: trip.id, planned: false, expense: { id: crypto.randomUUID(), description: input.name, amount: value, date: on } satisfies ExpenseInput },
      name: clean(input.name),
      after: `${tripMoney(value, data.currency)} · ${dayText(on, data.today)} · ${clean(trip.title)}`,
      title: "Wydatek dodany",
      openTitle: "Dodać wydatek?",
      link: linkTo(trip),
    };
  },
  scope: ({ planned, expense }) => [{ table: planned ? "trip_expenses" : "money_transactions", column: "id", values: [expense.id] }],
  run: ({ tripId, planned, expense }) => (planned ? addPlannedExpense(tripId, { id: expense.id, name: expense.description, amount: expense.amount }) : addTripExpense(tripId, expense)),
});

const linkedTo = (id: string, { payments }: Pick<TripSummary, "payments">) => payments.filter((p) => p.expenseId === id).map((p) => p.id);
// Payments by their ids: deleting the plan unlinks them, so its id would not find them any more
const plannedScope = (id: string, payments: string[]): Part[] => [
  { table: "trip_expenses", column: "id", values: [id] },
  { table: "money_transactions", column: "id", values: payments },
];

const payExpense = action({
  signature: `pay_trip_expense { id: "#…" planowanego wydatku, amount: zapłacona kwota, ${CURRENCY}, date?: "RRRR-MM-DD" najpóźniej dziś, more_to_come?: true } wpisuje zapłatę za planowany wydatek wyjazdu. Ta kwota zastępuje planowaną, a z more_to_come jest częścią, na przykład jednym tankowaniem, i reszta zostaje w planie`,
  schema: z.object({ id: refSchema, amount: amount.min(0.01), date: date.nullish(), more_to_come: z.boolean().nullish() }),
  async plan(input, env) {
    const data = await load(env);
    const { trip: t, found: e } = findIn(data, input.id, (x) => x.expenses, "planowany wydatek");
    const on = input.date ?? data.today;
    if (on > data.today) throw new Refusal(BAD_PAID_DAY);
    const pay = { id: crypto.randomUUID(), amount: cents(input.amount), date: on, isAll: !input.more_to_come };
    const { left } = expenseMoney(e, t.payments);
    return {
      input: { tripId: t.trip.id, id: e.id, pay, payments: linkedTo(e.id, t) },
      name: clean(e.name),
      before: `${tripMoney(left, data.currency)} w planie`,
      after: `zapłacone ${tripMoney(pay.amount, data.currency)} · ${dayText(on, data.today)} · ${pay.isAll ? "to już całość" : `w planie zostaje ${tripMoney(Math.max(0, left - pay.amount), data.currency)}`}`,
      title: "Zapłata zapisana",
      openTitle: "Zapisać zapłatę?",
      link: linkTo(t.trip),
    };
  },
  scope: ({ id, pay, payments }) => plannedScope(id, [...payments, pay.id]),
  run: ({ tripId, id, pay }) => payPlannedExpense(tripId, id, pay),
});

const deleteExpense = action({
  signature: 'delete_trip_expense { id: "#…" } usuwa wydatek wyjazdu, zapłacony albo planowany (zapłacone części zostają)',
  schema: z.object({ id: refSchema }),
  isRemoval: true,
  async plan({ id }, env) {
    const data = await load(env);
    const planned = data.trips.flatMap((t) => t.expenses.filter((e) => hasRef(e.id, id)).map((e) => ({ t, e })))[0];
    if (planned) {
      const { t, e } = planned;
      return { input: { tripId: t.trip.id, id: e.id, payments: linkedTo(e.id, t) as string[] | null }, name: clean(e.name), before: `${tripMoney(expenseMoney(e, t.payments).left, data.currency)} w planie`, title: "Planowany wydatek usunięty", openTitle: "Usunąć planowany wydatek?", link: linkTo(t.trip) };
    }
    const { trip: t, found: p } = findIn(data, id, (x) => otherExpenses(x.payments), "wydatek");
    return { input: { tripId: t.trip.id, id: p.id, payments: null as string[] | null }, name: label(p.description), before: `${tripMoney(p.amount, data.currency)} · ${dayText(p.date, data.today)}`, title: "Wydatek usunięty", openTitle: "Usunąć wydatek?", link: linkTo(t.trip) };
  },
  scope: ({ id, payments }) => (payments ? plannedScope(id, payments) : [{ table: "money_transactions", column: "id", values: [id] }]),
  run: ({ tripId, id, payments }) => (payments ? deletePlannedExpense(tripId, id) : deleteTripExpense(tripId, id)),
});

// Everything of one trip; the details and code of a booking are never shown
function rowsOf(t: TripSummary, currency: string): string[] {
  const { trip, points, bookings, items, expenses, payments } = t;
  const money = (value: number) => tripMoney(value, currency);
  const facts = [trip.country && clean(trip.country), `${trip.people} os.`, `budżet ${money(trip.budget)}`, trip.stay && `nocleg: ${clean(trip.stay)}${trip.stayAt ? "" : trip.stayAddress ? " (adresu nie ma na mapie)" : " (bez adresu)"}`, trip.keep.length > 0 && `zostają zajęcia: ${trip.keep.map((k) => clean(k)).join(", ")}`, !trip.inCalendar && "poza kalendarzem"];
  const offMap = new Set(tripStays(t).flatMap((s) => (s.booking && !s.at ? s.booking.id : [])));
  const costOf = (p: TripPoint) => {
    const paid = pointPaid(p.id, payments);
    return paid ? `, zapłacone ${money(paid.amount)}` : p.cost > 0 ? `, planowany koszt ${money(p.cost)}` : "";
  };
  const things = (done: boolean) => items.filter((i) => i.done === done).map((i) => clean(i.title)).join(", ") || "nic";
  return [
    `${refOf(trip.id)} wyjazd „${clean(trip.title)}” ${trip.start} – ${trip.end}, ${facts.filter(Boolean).join(", ")}`,
    ...[...points]
      .sort((a, b) => a.day - b.day || (a.startMin ?? -1) - (b.startMin ?? -1))
      .map((p) => `${refOf(p.id)} punkt planu ${[addDays(trip.start, p.day - 1), hoursOf(p), `„${clean(p.title)}”`].filter(Boolean).join(" ")}${p.place ? `, miejsce: ${clean(p.place)}${p.at ? "" : " (nie ma go na mapie)"}` : ""}${costOf(p)}${p.inCalendar ? ", w kalendarzu" : ""}`),
    ...bookings.map((b) => {
      const { left } = bookingMoney(b, trip.people, payments);
      return `${refOf(b.id)} rezerwacja (${KIND_LABEL[b.kind]}) ${[`„${clean(b.title)}”`, whenOf(b)].filter(Boolean).join(" ")}${offMap.has(b.id) ? " (nie ma go na mapie)" : ""}${left > 0 ? `, do zapłaty ${money(left)}${b.dueDate ? ` do ${b.dueDate}` : ""}` : ""}${b.securityDeposit > 0 ? `, kaucja zwrotna ${money(b.securityDeposit)}` : ""}`;
    }),
    ...expenses.map((e) => {
      const { paid, left } = expenseMoney(e, payments);
      return `${refOf(e.id)} planowany wydatek „${clean(e.name)}”, zostało ${money(left)}${paid ? `, zapłacone ${money(paid)}` : ""}`;
    }),
    ...otherExpenses(payments).map((p) => `${refOf(p.id)} wydatek ${p.date} „${label(p.description)}” ${money(p.amount)}${p.expenseId ? ", część planowanego" : ""}`),
    ...(items.length > 0 ? [`Pakowanie „${clean(trip.title)}”: spakowane: ${things(true)}; niespakowane: ${things(false)}`] : []),
  ];
}

const MAX_LINES = 60;

export const travel: AppModule = {
  actions: {
    save_trip: saveTrip,
    delete_trip: deleteTripAction,
    restore_on_trip: restoreActivity,
    add_trip_points: addPoints,
    edit_trip_point: editPoint,
    delete_trip_points: deletePoints,
    save_packing: savePacking,
    delete_packing: deletePacking,
    save_booking: saveBookingAction,
    delete_booking: deleteBookingAction,
    refund_booking: refund,
    add_trip_expense: addExpense,
    pay_trip_expense: payExpense,
    delete_trip_expense: deleteExpense,
  },
  always: async (env) => [await currencyLine(env)],
  async list(env, { from, to, name }) {
    const data = await load(env);
    const wanted = plain(name ?? "");
    const lines = data.trips
      .filter((t) => (from || to || name ? t.trip.end >= (from ?? "") && t.trip.start <= (to ?? "9999") : t.state !== "past"))
      .flatMap((t) => rowsOf(t, data.currency).filter((line) => plain(t.trip.title).includes(wanted) || plain(line).includes(wanted)));
    return lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `(Pokazane ${MAX_LINES} z ${lines.length}. Resztę pokaże nazwa albo daty wyjazdu.)`] : lines;
  },
};
