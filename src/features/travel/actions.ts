"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshApp } from "@/lib/refresh-app";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import { defaultAccount } from "@/features/money/default-account";
import { SAVE_ERROR } from "@/features/pages/messages";
import { plPlural } from "@/features/sport/model";
import type { ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/types/database";
import { cityCode, isKnownCity, samePlaceName } from "./airports";
import { findAddress, findRoute, searchPlaces, type FoundCity, type Place } from "./geo";
import { loadSnapshot, loadTripProfile } from "./load-travel";
import { findDestination, isVaguer, tooOften } from "./locate";
import { bookingMoney, bookingName, dayRoute, HOME, nextPayments, nights, otherExpenses, samePlace, stayLeg, tripHome, tripRoutes, type LatLon, type Trip, type TripData, type TripPayment } from "./model";
import { templateItems, type Template } from "./packing";
import { spotOf, type SavedRoute, type Travel } from "./routes";
import {
  BAD_PAID_DAY,
  bookingProblem,
  bookingSchema,
  createUndoSchema,
  editTripSchema,
  expensePaySchema,
  expenseSchema,
  plannedExpenseSchema,
  idSchema,
  itemSchema,
  moveSchema,
  nearSchema,
  newTripSchema,
  packTemplateSchema,
  pointPaySchema,
  pointSchema,
  travelSchema,
  countrySchema,
  querySchema,
  refundSchema,
  skipKeySchema,
  type BookingInput,
  type EditTripInput,
  type ExpenseInput,
  type ExpensePayInput,
  type PlannedExpenseInput,
  type MoveInput,
  type NewTripInput,
  type PointInput,
  type PointPayInput,
  type RefundInput,
} from "./schemas";

// undo: only after createTrip, for undoCreateTrip
// blocksLeft: the trip is there, but a block meant for the Trash stayed in the plan
export type TripResult = ActionResult & { undo?: Json; blocksLeft?: true };
type Db = SupabaseClient<Database>;
type Failure = { ok: false; message: string };
type TrashedRows = "points" | "bookings" | "payments";
type Change = { supabase: Db; userId: string; state: TripData; inTrash: (rows: TrashedRows, id: string) => boolean; getToday: () => Promise<IsoDate> };

const NO_TRIP = "Nie ma już takiego wyjazdu.";
const NO_POINT = "Nie ma już takiego punktu planu.";
const NO_EXPENSE = "Nie ma już takiego wydatku.";
const NO_BOOKING = "Nie ma już takiej rezerwacji.";
const MESSAGES: Record<string, string> = {
  trip_not_found: NO_TRIP,
  booking_not_found: NO_BOOKING,
  point_not_found: NO_POINT,
  payment_not_found: "Zapłata zmieniła się w międzyczasie. Odśwież stronę.",
  points_out_of_range: "Skrócenie wyjazdu usunie punkty planu. Zaznacz zgodę.",
  refund_too_big: "Zwroty nie mogą być większe niż zapłacona kwota.",
};
const fromDbError = (error: { message: string }): Failure => ({ ok: false, message: MESSAGES[error.message] ?? SAVE_ERROR });

async function authenticate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

function refresh() {
  refreshApp();
}

// `write` returns an error, or null on success
async function changeTrip<S extends z.ZodType>(
  tripId: string,
  schema: S,
  input: unknown,
  write: (c: Change & { data: z.output<S> }) => Promise<Failure | null>,
): Promise<TripResult> {
  const { supabase, userId } = await authenticate();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  if (!idSchema.safeParse(tripId).success) return { ok: false, message: NO_TRIP };
  try {
    const before = await loadSnapshot(supabase, tripId);
    if (!before) return { ok: false, message: NO_TRIP };
    const getToday = async () => (await loadTripProfile(supabase, userId)).today;
    // A repeated delete finds the row of this trip already in the trash
    const inTrash = (rows: TrashedRows, id: string) => (before.snapshot as Record<TrashedRows, { id: string; deleted_at: string | null }[]>)[rows].some((r) => r.id === id && r.deleted_at !== null);
    const failure = await write({ supabase, userId, data: parsed.data, state: before.data, inTrash, getToday });
    if (failure) return failure;
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, message: SAVE_ERROR };
  }
}

// A missing row is an error too
async function check(q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, missing: string): Promise<Failure | null> {
  const { data, error } = await q;
  return error ? fromDbError(error) : data?.length ? null : { ok: false, message: missing };
}

const tripColumns = (t: Omit<NewTripInput, "oneOff" | "route" | "stay" | "stayAddress" | "stayAt">) => ({
  title: t.title,
  country: t.country,
  start_date: t.start,
  end_date: t.end,
  people: t.people,
  budget: t.budget / 100,
  template: t.template,
  color: t.color,
  in_calendar: t.inCalendar,
  keep: t.keep,
});
// create_trip deletes blocks for good, so they go to the Trash separately, with the same conditions: one-off and within
// the trip. false = some block stayed
async function trashOneOff(supabase: Db, userId: string, ids: string[], from: IsoDate, to: IsoDate): Promise<boolean> {
  if (ids.length === 0) return true;
  try {
    const { data, error } = await supabase.from("blocks").select("id").in("id", ids).eq("user_id", userId).is("recurrence", null).gte("start_local", from).lt("start_local", addDays(to, 1));
    if (error) return false;
    const results = await Promise.all(data.map((b) => supabase.rpc("trash_block", { p_id: b.id })));
    return results.every((r) => !r.error);
  } catch {
    return false;
  }
}

// An unknown place leaves the trip without a marker, but does not block the save
export async function createTrip(input: NewTripInput): Promise<TripResult> {
  const { supabase, userId } = await authenticate();
  const parsed = newTripSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? SAVE_ERROR };
  const t = parsed.data;
  try {
    const { today } = await loadTripProfile(supabase, userId);
    // Accounts and the travel category have to exist before the first payment
    const moneySetup = await supabase.rpc("ensure_money", { p_month: `${today.slice(0, 7)}-01` });
    if (moneySetup.error) return fromDbError(moneySetup.error);
    // Too many requests are as when the map does not answer
    const city = tooOften(userId) ? undefined : await findDestination(t.title, t.country);
    const stayAt = t.stayAt ?? (t.stayAddress && !tooOften(userId) ? await findAddress(`${t.stayAddress}, ${t.title}`, city ?? null) : null);
    const { data, error } = await supabase.rpc("create_trip", {
      p: {
        ...tripColumns(t),
        country: t.country || (city?.country ?? ""),
        route: t.route || `${HOME.code} → ${cityCode(t.title)}`,
        stay: t.stay ?? "",
        stay_address: t.stayAddress ?? "",
        stay_lat: stayAt?.lat ?? null,
        stay_lon: stayAt?.lon ?? null,
        lat: city?.lat ?? null,
        lon: city?.lon ?? null,
        tz: city?.tz ?? null,
        items: templateItems(t.template),
        one_off: t.oneOff.filter((b) => b.action === "move"),
      },
    });
    if (error) return fromDbError(error);
    const w = data as { id: string; undo: Json };
    const toTrash = t.oneOff.flatMap((b) => (b.action === "delete" ? [b.id] : []));
    const trashed = await trashOneOff(supabase, userId, toTrash, t.start > today ? t.start : today, t.end);
    refresh();
    return { ok: true, id: w.id, undo: w.undo, ...(trashed ? {} : { blocksLeft: true as const }) };
  } catch {
    return { ok: false, message: SAVE_ERROR };
  }
}

export async function undoCreateTrip(undo: Json): Promise<ActionResult> {
  const { supabase } = await authenticate();
  if (!createUndoSchema.safeParse(undo).success) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.rpc("undo_create_trip", { p_undo: undo });
  if (error) return fromDbError(error);
  refresh();
  return { ok: true };
}

// A new destination or stay address is looked up again. When the map does not answer, the old position stays; when it
// does not know the place, the old one goes only if the name really differs (not just the country or an added word).
// before: what the form was changed from. A repeated save finds the new title already saved, and without it the route
// would go back to the old one.
export async function updateTrip(tripId: string, input: EditTripInput, before?: Pick<Trip, "title" | "route">): Promise<TripResult> {
  return changeTrip(tripId, editTripSchema, input, async ({ supabase, userId, data: t, state }) => {
    const previous = state.trip;
    const sameDestination = samePlaceName(t.title, previous.title);
    const destinationChanged = t.title !== previous.title || t.country !== previous.country || previous.at === null;
    const found = destinationChanged && !tooOften(userId) ? await findDestination(t.title, t.country) : undefined;
    const city = isVaguer(found, t, previous) ? undefined : found;
    const newDestination = city || (city === null && !sameDestination) ? { at: city, tz: city?.tz ?? null } : null;
    const at: LatLon | null = newDestination ? newDestination.at : previous.at;

    const stayChanged = t.stayAt === undefined && t.stayAddress !== "" && (t.stayAddress !== previous.stayAddress || t.title !== previous.title || previous.stayAt === null);
    const address = stayChanged && !tooOften(userId) ? await findAddress(`${t.stayAddress}, ${t.title}`, at) : undefined;
    // A place chosen on the map can have no address; it goes only with the whole stay
    const isStayRemoved = t.stayAddress === "" && (previous.stayAddress !== "" || t.stay === "");
    const replaceStay = isStayRemoved || address || (address === null && !(sameDestination && samePlaceName(t.stayAddress, previous.stayAddress)));
    const stayAt = t.stayAt !== undefined ? t.stayAt : replaceStay ? (address ?? null) : previous.stayAt;
    // A route we filled in follows the new destination, one changed by hand stays. "Lizbona z Olą" is still LIS, not
    // LIZ.
    const routeFor = (title: string) => `${tripHome(previous).code} → ${cityCode(title)}`;
    const from = before ?? previous;
    const route = t.route === from.route && t.route === routeFor(from.title) && (isKnownCity(t.title) || !samePlaceName(t.title, from.title)) ? routeFor(t.title) : t.route;
    const { error } = await supabase.rpc("update_trip", {
      p_id: tripId,
      p: {
        ...tripColumns(t),
        route,
        stay: t.stay,
        stay_address: t.stayAddress,
        stay_lat: stayAt?.lat ?? null,
        stay_lon: stayAt?.lon ?? null,
        ...(newDestination && { lat: at?.lat ?? null, lon: at?.lon ?? null, tz: newDestination.tz }),
        drop_points: t.dropPoints,
      },
      p_items: t.template === previous.template ? null : templateItems(t.template),
    });
    return error && fromDbError(error);
  });
}

// One field of a trip, the rest as it is saved now: the caller may hold an older copy
async function changeField(supabase: Db, trip: Trip, change: Partial<Pick<Trip, "inCalendar" | "template">>, items: ReturnType<typeof templateItems> | null) {
  const { stayAt, stay, stayAddress, route } = trip;
  const { error } = await supabase.rpc("update_trip", {
    p_id: trip.id,
    p: { ...tripColumns({ ...trip, color: trip.color as NewTripInput["color"], ...change }), route, stay, stay_address: stayAddress, stay_lat: stayAt?.lat ?? null, stay_lon: stayAt?.lon ?? null, drop_points: false },
    p_items: items,
  });
  return error && fromDbError(error);
}
export async function setTripCalendar(tripId: string, on: boolean): Promise<TripResult> {
  return changeTrip(tripId, z.boolean(), on, ({ supabase, data, state }) => changeField(supabase, state.trip, { inCalendar: data }, null));
}
// Also when the trip already had this template and its list was emptied
export async function fillPackingList(tripId: string, template: Template): Promise<TripResult> {
  return changeTrip(tripId, packTemplateSchema, template, ({ supabase, data, state }) => changeField(supabase, state.trip, { template: data }, templateItems(data)));
}

// A repeated save finds the trip where the first one put it
async function checkMoved(supabase: Db, userId: string, tripId: string, toTrash: boolean) {
  const { data, error } = await supabase.from("trips").select("deleted_at").eq("id", tripId).eq("user_id", userId).maybeSingle();
  if (error) return { ok: false as const, message: SAVE_ERROR };
  return data && (data.deleted_at !== null) === toTrash ? null : { ok: false as const, message: NO_TRIP };
}

// To the trash together with the payments, which come back with the trip (restore_trip)
export async function deleteTrip(tripId: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(tripId).success) return { ok: false, message: NO_TRIP };
  const { error } = await supabase.rpc("delete_trip", { p_id: tripId, p_payments: "remove" });
  const failure = error?.message === "trip_not_found" ? await checkMoved(supabase, userId, tripId, true) : error && fromDbError(error);
  if (failure) return failure;
  refresh();
  return { ok: true };
}

export async function restoreTrip(tripId: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(tripId).success) return { ok: false, message: NO_TRIP };
  const { error } = await supabase.rpc("restore_trip", { p_id: tripId });
  const failure = error?.message === "trip_not_found" ? await checkMoved(supabase, userId, tripId, false) : error && fromDbError(error);
  if (failure) return failure;
  refresh();
  return { ok: true };
}

// An item restored into a deleted trip would be invisible
const tripInTrash = (title: string): Failure => ({ ok: false, message: `Wyjazd „${title}” jest w Koszu. Najpierw przywróć wyjazd.` });

export async function restorePoint(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_POINT };
  const { data, error } = await supabase
    .from("trip_points")
    .select("day, trips!inner(title, start_date, end_date, deleted_at)")
    .eq("id", id)
    .eq("user_id", userId)
    .not("deleted_at", "is", null)
    .maybeSingle();
  if (error) return fromDbError(error);
  if (!data) return { ok: false, message: NO_POINT };
  const { trips: trip, day } = data;
  if (trip.deleted_at !== null) return tripInTrash(trip.title);
  // A trip shortened after the point was deleted no longer has its day
  const days = nights({ start: trip.start_date, end: trip.end_date }) + 1;
  if (day > days) return { ok: false, message: `Punkt był w dniu ${day}, a wyjazd „${trip.title}” ma teraz ${plPlural(days, "dzień", "dni", "dni")}. Najpierw wydłuż wyjazd.` };
  const failure = await check(supabase.from("trip_points").update({ deleted_at: null }).eq("id", id).eq("user_id", userId).select("id"), NO_POINT);
  if (failure) return failure;
  refresh();
  return { ok: true };
}

// Payments deleted with the booking come back with it (trigger trip_booking_back)
export async function restoreBooking(id: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: NO_BOOKING };
  const { data, error } = await supabase.from("trip_bookings").select("trips!inner(title, deleted_at)").eq("id", id).eq("user_id", userId).not("deleted_at", "is", null).maybeSingle();
  if (error) return fromDbError(error);
  if (!data) return { ok: false, message: NO_BOOKING };
  if (data.trips.deleted_at !== null) return tripInTrash(data.trips.title);
  const failure = await check(supabase.from("trip_bookings").update({ deleted_at: null }).eq("id", id).eq("user_id", userId).select("id"), NO_BOOKING);
  if (failure) return failure;
  refresh();
  return { ok: true };
}

// Only from the trash. The cascade takes the plan, bookings and list of a trip; payments kept in money only lose the
// link.
async function deleteForever(table: "trips" | "trip_points" | "trip_bookings", id: string, missing: string): Promise<ActionResult> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(id).success) return { ok: false, message: missing };
  const failure = await check(supabase.from(table).delete().eq("id", id).eq("user_id", userId).not("deleted_at", "is", null).select("id"), missing);
  if (failure) return failure;
  refresh();
  return { ok: true };
}
export async function deleteTripForever(id: string): Promise<ActionResult> {
  return deleteForever("trips", id, NO_TRIP);
}
export async function deletePointForever(id: string): Promise<ActionResult> {
  return deleteForever("trip_points", id, NO_POINT);
}
export async function deleteBookingForever(id: string): Promise<ActionResult> {
  return deleteForever("trip_bookings", id, NO_BOOKING);
}

// Every trip with that day gets the key, because an overlapping one would go on skipping the activity
export async function restoreSkipped(tripId: string, key: string): Promise<TripResult> {
  return changeTrip(tripId, skipKeySchema, key, async ({ supabase, userId, data: skipKey }) => {
    const day = skipKey.slice(-10);
    const { data, error } = await supabase.from("trips").select("id, restored").eq("user_id", userId).is("deleted_at", null).lte("start_date", day).gte("end_date", day);
    if (error) return fromDbError(error);
    for (const row of data) {
      if (row.restored.includes(skipKey)) continue;
      const failure = await check(supabase.from("trips").update({ restored: [...row.restored, skipKey] }).eq("id", row.id).select("id"), NO_TRIP);
      if (failure) return failure;
    }
    return null;
  });
}

const OUTSIDE_TRIP = "Punkt planu musi zostać w dniach wyjazdu.";

// Every payment of a point is one row, so paying again corrects it. null = not paid.
async function writePointPayment({ supabase, userId, state, getToday }: Change, point: { id: string; title: string }, pay: PointPayInput | null): Promise<Failure | null> {
  const own = state.payments.filter((p) => p.pointId === point.id);
  if (pay) {
    const today = await getToday();
    if (pay.date > today) return { ok: false, message: BAD_PAID_DAY };
    const { account, category } = await accountAndCategory(supabase, userId, today);
    if (!account || !category) return { ok: false, message: SAVE_ERROR };
    const amounts = { amount: pay.amount / 100, date: pay.date, description: point.title };
    const { error } = own.length
      ? await supabase.from("money_transactions").update(amounts).eq("id", own[0].id).eq("user_id", userId)
      : await supabase.from("money_transactions").upsert({ ...amounts, id: pay.id, user_id: userId, kind: "expense", category_id: category, account_id: account, trip_id: state.trip.id, point_id: point.id, outside: !state.trip.inMoney });
    if (error) return fromDbError(error);
  }
  const removed = pay ? own.slice(1) : own;
  if (removed.length === 0) return null;
  const { error } = await supabase.from("money_transactions").update({ deleted_at: new Date().toISOString() }).in("id", removed.map((p) => p.id)).eq("user_id", userId);
  return error && fromDbError(error);
}

export async function payPoint(tripId: string, pointId: string, pay: PointPayInput | null): Promise<TripResult> {
  return changeTrip(tripId, pointPaySchema.nullable(), pay, async (change) => {
    const point = change.state.points.find((p) => p.id === pointId);
    return point ? writePointPayment(change, point, change.data) : { ok: false, message: NO_POINT };
  });
}

// pay: undefined leaves the payment as it is
export async function savePoint(tripId: string, input: PointInput, pay?: PointPayInput | null): Promise<TripResult> {
  return changeTrip(tripId, z.object({ point: pointSchema, pay: pointPaySchema.nullish() }), { point: input, pay }, async (change) => {
    const { supabase, state } = change;
    const { point: p } = change.data;
    if (change.inTrash("points", p.id)) return { ok: false, message: NO_POINT };
    if (p.day > nights(state.trip) + 1) return { ok: false, message: OUTSIDE_TRIP };
    if (change.data.pay && change.data.pay.date > (await change.getToday())) return { ok: false, message: BAD_PAID_DAY };
    const columns = {
      day: p.day,
      start_min: p.startMin,
      end_min: p.endMin,
      title: p.title,
      cost: p.cost / 100,
      in_calendar: p.inCalendar,
      place: p.place,
      address: p.address,
      lat: p.at?.lat ?? null,
      lon: p.at?.lon ?? null,
      kind: p.kind,
      at_stay: p.atStay,
    };
    const table = supabase.from("trip_points");
    const previous = state.points.find((x) => x.id === p.id);
    // The chosen travel mode was for the old place
    const failure = await (previous
      ? check(table.update({ ...columns, ...(!samePlace(previous, p) && { travel: null }) }).eq("id", p.id).eq("trip_id", tripId).select("id"), NO_POINT)
      : check(table.insert({ ...columns, id: p.id, trip_id: tripId }).select("id"), NO_POINT));
    return failure ?? (change.data.pay === undefined ? null : writePointPayment(change, p, change.data.pay));
  });
}

// keep: the payment stays among other expenses
export async function deletePoint(tripId: string, pointId: string, keep: boolean): Promise<TripResult> {
  return changeTrip(tripId, idSchema, pointId, async ({ supabase, data, state, inTrash }) => {
    if (inTrash("points", data)) return null;
    if (!state.points.some((p) => p.id === data)) return { ok: false, message: NO_POINT };
    const { error } = await supabase.rpc("delete_trip_point", { p_id: data, p_keep: keep === true });
    return error && fromDbError(error);
  });
}

export async function movePoint(tripId: string, pointId: string, to: MoveInput): Promise<TripResult> {
  return changeTrip(tripId, moveSchema, to, async ({ supabase, data, state }) => {
    if (data.day > nights(state.trip) + 1) return { ok: false, message: OUTSIDE_TRIP };
    if (!state.points.some((p) => p.id === pointId)) return { ok: false, message: NO_POINT };
    return check(supabase.from("trip_points").update({ day: data.day, start_min: data.startMin, end_min: data.endMin }).eq("id", pointId).eq("trip_id", tripId).select("id"), NO_POINT);
  });
}

export async function setPointCalendar(tripId: string, pointId: string, on: boolean): Promise<TripResult> {
  return changeTrip(tripId, idSchema, pointId, async ({ supabase, data, state }) => {
    if (on && state.points.some((p) => p.id === data && p.startMin === null)) return { ok: false, message: "Dodaj godzinę startu, żeby punkt trafił do Kalendarza." };
    return check(supabase.from("trip_points").update({ in_calendar: on === true }).eq("id", data).eq("trip_id", tripId).is("deleted_at", null).select("id"), NO_POINT);
  });
}

// null = the default mode. The route is fetched later (loadRoute).
export async function setTravel(tripId: string, pointIds: string[], travel: Travel | null, nights: number[] = []): Promise<TripResult> {
  return changeTrip(tripId, travelSchema, { pointIds, nights, travel }, async ({ supabase, data, state }) => {
    const routes = tripRoutes(state);
    const rows = data.nights.flatMap((day) => {
      const leg = routes[day - 1]?.legs.find((l) => l.pointId === null);
      return leg ? [{ trip_id: tripId, day, spot: spotOf(leg.to), travel: data.travel }] : [];
    });
    const { error } = rows.length ? await supabase.from("trip_stay_legs").upsert(rows, { onConflict: "trip_id,day" }) : { error: null };
    if (error) return fromDbError(error);
    if (!data.pointIds.length) return null;
    return check(supabase.from("trip_points").update({ travel: data.travel }).in("id", data.pointIds).eq("trip_id", tripId).is("deleted_at", null).select("id"), NO_POINT);
  });
}

// For save_trip_booking: an existing payment with its id, a new one without
const toDbPayment = (p: TripPayment, existing: TripPayment[]) => ({
  ...(existing.some((s) => s.id === p.id) && { id: p.id }),
  amount: p.amount / 100,
  date: p.date,
  description: p.description,
});

// The database needs both on every expense
async function accountAndCategory(supabase: Db, userId: string, today: IsoDate) {
  const account = await defaultAccount(supabase, userId, today);
  const { data, error } = await supabase.from("money_categories").select("id").eq("user_id", userId).eq("system_key", "trip").is("deleted_at", null).maybeSingle();
  if (error) throw new Error(error.message);
  return { account, category: data?.id ?? null };
}

export async function saveBooking(tripId: string, input: BookingInput): Promise<TripResult> {
  return changeTrip(tripId, bookingSchema, input, async ({ supabase, data: b, state, getToday }) => {
    // Unknown id = a new booking; the database refuses one deleted in another tab
    const existing = state.bookings.find((x) => x.id === b.id);
    const payments = state.payments.filter((p) => p.bookingId === b.id);
    const problem = bookingProblem(b, state.trip, await getToday(), existing?.dueDate, existing && bookingMoney(existing, state.trip.people, payments).refunded);
    if (problem) return { ok: false, message: problem.message };

    const gross = b.price * (b.per === "person" ? state.trip.people : 1);
    const now = new Date().toISOString();
    const paymentsAfter = nextPayments(b, payments, gross, b.pay, () => "", now);
    const { error } = await supabase.rpc("save_trip_booking", {
      p: {
        id: b.id,
        trip_id: tripId,
        kind: b.kind,
        title: b.title,
        details: b.details,
        code: b.code,
        price: b.price / 100,
        per: b.per,
        date: b.date,
        start_min: b.startMin,
        end_min: b.endMin,
        date2: b.date2,
        start2: b.start2,
        end2: b.end2,
        in_calendar: b.inCalendar,
        // A paid booking remembers its due date: when its payment is deleted in money, it is due again, with a reminder
        due_date: b.pay.mode === "paid" || gross === 0 ? (existing?.dueDate ?? null) : b.dueDate,
        security_deposit: b.securityDeposit ? b.securityDeposit / 100 : null,
        address: b.address,
        lat: b.at?.lat ?? null,
        lon: b.at?.lon ?? null,
        payments: paymentsAfter.map((p) => toDbPayment(p, payments)),
      },
    });
    return error && fromDbError(error);
  });
}

// keep: the payment stays among other expenses
export async function deleteBooking(tripId: string, bookingId: string, keep: boolean): Promise<TripResult> {
  return changeTrip(tripId, idSchema, bookingId, async ({ supabase, data, state, inTrash }) => {
    if (inTrash("bookings", data)) return null;
    if (!state.bookings.some((b) => b.id === data)) return { ok: false, message: NO_BOOKING };
    const { error } = await supabase.rpc("delete_trip_booking", { p_id: data, p_keep: keep === true });
    return error && fromDbError(error);
  });
}

// It only adds, and the database counts the rest, so a payment from another tab stays and nothing is paid twice
export async function payBooking(tripId: string, bookingId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, bookingId, async ({ supabase, data, state, getToday }) => {
    const b = state.bookings.find((x) => x.id === data);
    if (!b) return { ok: false, message: NO_BOOKING };
    const { gross, left, paidIn } = bookingMoney(b, state.trip.people, state.payments);
    // Another tab has already paid it
    if (left === 0) return null;
    const rest = { up_to: gross / 100, date: await getToday(), description: paidIn ? `${bookingName(b.title)}, reszta` : b.title };
    const { error } = await supabase.rpc("save_trip_booking", { p: { id: data, add: [rest] } });
    return error && fromDbError(error);
  });
}

// The database checks that it does not exceed the payments
export async function refundBooking(tripId: string, bookingId: string, input: RefundInput): Promise<TripResult> {
  return changeTrip(tripId, refundSchema, input, async ({ supabase, data: refund, state, getToday }) => {
    const b = state.bookings.find((x) => x.id === bookingId);
    if (!b) return { ok: false, message: NO_BOOKING };
    const entry = { id: refund.id, amount: -refund.amount / 100, date: await getToday(), description: `${bookingName(b.title)}, zwrot` };
    const { error } = await supabase.rpc("save_trip_booking", { p: { id: b.id, add: [entry] } });
    return error && fromDbError(error);
  });
}

export async function setBookingCalendar(tripId: string, bookingId: string, on: boolean): Promise<TripResult> {
  return changeTrip(tripId, idSchema, bookingId, ({ supabase, data }) =>
    check(supabase.from("trip_bookings").update({ in_calendar: on === true }).eq("id", data).eq("trip_id", tripId).is("deleted_at", null).select("id"), NO_BOOKING),
  );
}

// Without a date: today. A repeated id updates the same entry.
export async function addTripExpense(tripId: string, input: ExpenseInput): Promise<TripResult> {
  return changeTrip(tripId, expenseSchema, input, (change) => writeExpense(change, change.data));
}

async function writeExpense({ supabase, userId, state, getToday }: Change, expense: ExpenseInput, plannedId?: string): Promise<Failure | null> {
  const today = await getToday();
  if (expense.date !== undefined && expense.date > today) return { ok: false, message: "Data zapłaty: dd.mm.rrrr, najpóźniej dziś." };
  const { account, category } = await accountAndCategory(supabase, userId, today);
  if (!account || !category) return { ok: false, message: SAVE_ERROR };
  const { error } = await supabase.from("money_transactions").upsert({
    id: expense.id, user_id: userId, kind: "expense", date: expense.date ?? today, description: expense.description, amount: expense.amount / 100, category_id: category, account_id: account, trip_id: state.trip.id, outside: !state.trip.inMoney,
    ...(plannedId && { expense_id: plannedId }),
  });
  return error && fromDbError(error);
}

export async function addPlannedExpense(tripId: string, input: PlannedExpenseInput): Promise<TripResult> {
  return changeTrip(tripId, plannedExpenseSchema, input, async ({ supabase, data, state }) => {
    // The first try did save it
    if (state.expenses.some((e) => e.id === data.id)) return null;
    const { error } = await supabase.from("trip_expenses").insert({ id: data.id, trip_id: tripId, name: data.name, amount: data.amount / 100 });
    return error && fromDbError(error);
  });
}

// The payment goes first: when deleting the plan fails, a retry saves the same payment again
export async function payPlannedExpense(tripId: string, expenseId: string, input: ExpensePayInput): Promise<TripResult> {
  return changeTrip(tripId, expensePaySchema, input, async (change) => {
    const { data: pay, state, supabase } = change;
    const planned = state.expenses.find((e) => e.id === expenseId);
    if (!planned) return state.payments.some((p) => p.id === pay.id) ? null : { ok: false, message: NO_EXPENSE };
    const failure = await writeExpense(change, { id: pay.id, description: planned.name, amount: pay.amount, date: pay.date }, planned.id);
    return failure ?? (pay.isAll ? check(supabase.from("trip_expenses").delete().eq("id", planned.id).eq("trip_id", tripId).select("id"), NO_EXPENSE) : null);
  });
}

// What was already paid stays among other expenses
export async function deletePlannedExpense(tripId: string, expenseId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, expenseId, async ({ supabase, data }) => {
    const { error } = await supabase.from("trip_expenses").delete().eq("id", data).eq("trip_id", tripId);
    return error && fromDbError(error);
  });
}

export async function deleteTripExpense(tripId: string, paymentId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, paymentId, async ({ supabase, data, state, inTrash }) => {
    if (inTrash("payments", data)) return null;
    if (!otherExpenses(state.payments).some((p) => p.id === data)) return { ok: false, message: NO_EXPENSE };
    return check(supabase.from("money_transactions").update({ deleted_at: new Date().toISOString() }).eq("id", data).eq("trip_id", tripId).is("deleted_at", null).select("id"), NO_EXPENSE);
  });
}

export async function toggleItem(tripId: string, itemId: string, done: boolean): Promise<TripResult> {
  return changeTrip(tripId, idSchema, itemId, ({ supabase, data }) =>
    check(supabase.from("trip_items").update({ done: done === true }).eq("id", data).eq("trip_id", tripId).select("id"), "Nie ma już takiej rzeczy na liście."),
  );
}

export async function addItem(tripId: string, input: z.input<typeof itemSchema>): Promise<TripResult> {
  return changeTrip(tripId, itemSchema, input, async ({ supabase, data, state }) => {
    // The first try did save it
    if (state.items.some((i) => i.id === data.id)) return null;
    const { error } = await supabase.from("trip_items").insert({ ...data, trip_id: tripId, position: Math.max(0, ...state.items.map((i) => i.position)) + 1 });
    return error && (error.code === "23505" ? { ok: false, message: `„${data.title}” jest już na liście.` } : fromDbError(error));
  });
}

export async function deleteItem(tripId: string, itemId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, itemId, ({ supabase, data }) =>
    check(supabase.from("trip_items").delete().eq("id", data).eq("trip_id", tripId).select("id"), "Nie ma już takiej rzeczy na liście."),
  );
}

export async function uncheckItems(tripId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, tripId, async ({ supabase }) => {
    const { error } = await supabase.from("trip_items").update({ done: false }).eq("trip_id", tripId).eq("done", true);
    return error && fromDbError(error);
  });
}

export async function markPackingSeen(tripId: string): Promise<TripResult> {
  return changeTrip(tripId, idSchema, tripId, ({ supabase }) => check(supabase.from("trips").update({ packing_seen: true }).eq("id", tripId).select("id"), NO_TRIP));
}

const ROUTES_PER_MINUTE = 60;

// An empty list when nothing is found, the map does not answer or there are too many requests. exact: Enter in the
// search box, asks the more precise server too
export async function findPlaces(q: string, near: LatLon | null, exact = false): Promise<Place[]> {
  const { userId } = await authenticate();
  const [parsedQuery, parsedNear] = [querySchema.safeParse(q), nearSchema.safeParse(near)];
  return parsedQuery.success && parsedNear.success && !tooOften(userId) ? searchPlaces(parsedQuery.data, parsedNear.data, exact === true) : [];
}

// Where the marker of a new trip will be. Call it when the field loses focus, not while typing
export async function lookupCity(title: string, country: string): Promise<FoundCity | null> {
  const { userId } = await authenticate();
  const [parsedTitle, parsedCountry] = [querySchema.safeParse(title), countrySchema.safeParse(country)];
  return parsedTitle.success && parsedCountry.success && !tooOften(userId) ? ((await findDestination(parsedTitle.data, parsedCountry.data)) ?? null) : null;
}

// pointId: null = the way to the stay at the end of the day.
// Positions come from the database, not from the client. null = no road, the route server does not answer or there are
// too many requests.
export async function loadRoute(tripId: string, day: number, pointId: string | null): Promise<SavedRoute | null> {
  const { supabase, userId } = await authenticate();
  if (!idSchema.safeParse(tripId).success) return null;
  const data = (await loadSnapshot(supabase, tripId))?.data;
  const leg = data && dayRoute(data, day).legs.find((l) => l.pointId === pointId);
  if (!leg || leg.travel === "straight") return null;
  const toStay = pointId === null ? stayLeg(data, day, leg.to) : undefined;
  if (leg.line) return (pointId === null ? toStay : data.points.find((p) => p.id === pointId))?.route ?? null;
  // A separate counter, so routes do not use up the place search
  if (tooOften(`routes:${userId}`, ROUTES_PER_MINUTE)) return null;
  const route = await findRoute(leg.travel, leg.from, leg.to);
  if (!route) return null;
  const result = { key: leg.key, ...route };
  // A failed write does no harm: the route is on screen anyway and is fetched again next time
  if (pointId !== null) await supabase.from("trip_points").update({ route: result }).eq("id", pointId).eq("trip_id", tripId);
  // A mode chosen for another stay goes away with it; otherwise it is left alone, because it can be changing right now
  else await supabase.from("trip_stay_legs").upsert({ trip_id: tripId, day, spot: spotOf(leg.to), route: result, ...(!toStay && data.stayLegs?.some((l) => l.day === day) && { travel: null }) }, { onConflict: "trip_id,day" });
  return result;
}
