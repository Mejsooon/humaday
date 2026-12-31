"use client";

import { useMemo, useRef } from "react";
import { toast } from "sonner";

import { save, savedToast, useSaves } from "@/lib/saves";
import {
  addItem,
  addTripExpense,
  deleteBooking,
  deletePoint,
  deleteTrip,
  deleteTripExpense,
  markPackingSeen,
  movePoint,
  payBooking,
  payPoint,
  refundBooking,
  restoreTrip,
  saveBooking,
  savePoint,
  setBookingCalendar,
  setPointCalendar,
  setTravel,
  toggleItem,
  uncheckItems,
  undoTrip,
  updateTrip,
  type TripResult,
} from "./actions";
import { bookingMoney, bookingName, lostPoints, nextPayments, nights, samePlace, tripSummary, type TravelData, type TripData, type TripPage, type TripPayment, type TripPoint, type TripSummary } from "./model";
import { templateItems, type PackGroup } from "./packing";
import type { Travel } from "./routes";
import type { BookingInput, EditTripInput, ExpenseInput, MoveInput, PointInput, PointPayInput, RefundInput } from "./schemas";

// The data of every screen is a list of trips: all of them, or the one the screen shows
const SCOPE = "travel";

// The list of trips with changes that are still being saved
export function useTrips({ trips, today }: Pick<TravelData, "trips" | "today">): TripSummary[] {
  const shown = useTripData(trips, trips);
  return useMemo(() => (shown === trips ? trips : shown.map((t) => tripSummary(t, today))), [shown, trips, today]);
}

export function removeTrip(trip: TripSummary, text: string) {
  const { id } = trip.trip;
  void save({
    scope: SCOPE,
    key: id,
    change: (trips: TripData[]) => trips.filter((t) => t.trip.id !== id),
    send: () => deleteTrip(id),
    onSaved: () =>
      savedToast(text, () =>
        save({ scope: SCOPE, key: id, change: (trips: TripData[]) => (trips.some((t) => t.trip.id === id) ? trips : [...trips, trip]), send: () => restoreTrip(id) }),
      ),
  });
}

// Undo returns the whole trip from before the change, so an older one would wipe a newer save. Every save (here and in
// the calendar) therefore hides the previous toast. The id differs each time, because sonner loses a toast shown under
// one that is just being hidden.
let toastCounter = 0;
export function nextTripToast(): string {
  toast.dismiss(`podroze-${toastCounter}`);
  return `podroze-${++toastCounter}`;
}
export const isLastTripToast = (id: string) => id === `podroze-${toastCounter}`;

// The same change for the screen and for the preview in the dialogs
export function applyTrip(d: TripData, input: EditTripInput): TripData {
  const kept = d.items.filter((i) => !i.fromTemplate || i.done);
  const lost = lostPoints(d.points, nights(input)).map((p) => p.id);
  return {
    ...d,
    trip: { ...d.trip, ...input },
    points: d.points.filter((p) => !lost.includes(p.id)),
    // Payments of the cut days stay as other expenses
    payments: d.payments.map((p) => (p.pointId && lost.includes(p.pointId) ? { ...p, pointId: null } : p)),
    items:
      input.template === d.trip.template
        ? d.items
        : [
            ...kept,
            ...templateItems(input.template)
              .filter((n) => !kept.some((i) => i.title.trim().toLowerCase() === n.title.toLowerCase()))
              .map((n, i) => ({ id: crypto.randomUUID(), ...n, done: false, fromTemplate: true, position: 1000 + i })),
          ],
  };
}
export function applyBooking(d: TripData, input: BookingInput): TripData {
  const { pay, ...fields } = input;
  const bookingId = input.id;
  const existing = d.bookings.find((b) => b.id === bookingId);
  const nextBooking = { ...fields, dueDate: pay.mode === "paid" ? (existing?.dueDate ?? null) : input.dueDate, createdAt: existing?.createdAt ?? new Date().toISOString() };
  const ownPayments = d.payments.filter((p) => p.bookingId === bookingId);
  const gross = input.price * (input.per === "person" ? d.trip.people : 1);
  return {
    ...d,
    bookings: existing ? d.bookings.map((b) => (b === existing ? nextBooking : b)) : [...d.bookings, nextBooking],
    payments: [...d.payments.filter((p) => p.bookingId !== bookingId), ...nextPayments(nextBooking, ownPayments, gross, pay, () => crypto.randomUUID(), new Date().toISOString())],
  };
}

export const useTripData = (server: unknown, trips: TripData[]) => useSaves<TripData[]>(SCOPE, server, trips);

// One change of a trip. All of them share the key of the trip, because undo restores the whole trip (`before`). message
// null = no toast and no undo.
export function saveTripChange(before: TripData, patch: (d: TripData) => TripData, send: () => Promise<TripResult>, message: string | null, creates = false): Promise<boolean> {
  const { id } = before.trip;
  const toastId = nextTripToast();
  const change = (next: (d: TripData) => TripData) => (trips: TripData[]) => trips.map((t) => (t.trip.id === id ? next(t) : t));
  let tries = 0;
  return save({
    scope: SCOPE,
    key: id,
    creates,
    change: change(patch),
    send: () => {
      tries++;
      return send();
    },
    onSaved: ({ undo }) => {
      // When the next save has already started, it shows the toast
      if (message === null || !isLastTripToast(toastId)) return;
      // The first try may have been saved although its answer was lost, and then the state read by the second one
      // already has this change
      const canUndo = undo !== undefined && tries === 1;
      savedToast(message, canUndo ? () => isLastTripToast(toastId) && save({ scope: SCOPE, key: id, change: change(() => before), send: () => undoTrip(undo) }) : undefined, toastId);
    },
  });
}

// `data`: the trip with changes that are still being saved
export function useTripSave(page: Pick<TripPage, "data" | "today">) {
  const id = page.data.trip.id;
  const own = useMemo(() => [page.data], [page.data]);
  // A trip deleted on the list leaves its kept page as it was
  const data = useTripData(page.data, own).find((t) => t.trip.id === id) ?? page.data;
  // The running action: a second click on the same thing is dropped
  const lastAction = useRef("");

  function run(action: unknown[], patch: (d: TripData) => TripData, send: () => Promise<TripResult>, message: string | null, creates = false) {
    const actionKey = JSON.stringify(action);
    if (lastAction.current === actionKey) return;
    lastAction.current = actionKey;
    void saveTripChange(data, patch, send, message, creates).then(() => {
      if (lastAction.current === actionKey) lastAction.current = "";
    });
  }

  const patchPoint = (pointId: string, change: Partial<TripPoint>) => (d: TripData): TripData => ({ ...d, points: d.points.map((p) => (p.id === pointId ? { ...p, ...change } : p)) });
  const withCreatedAt = (p: Omit<TripPayment, "createdAt">): TripPayment => ({ ...p, createdAt: new Date().toISOString() });
  const withPointPayment = (d: TripData, point: { id: string; title: string }, pay: PointPayInput | null): TripData => ({
    ...d,
    payments: [
      ...d.payments.filter((p) => p.pointId !== point.id),
      ...(pay ? [withCreatedAt({ id: pay.id, bookingId: null, pointId: point.id, amount: pay.amount, date: pay.date, description: point.title })] : []),
    ],
  });

  return {
    data,

    updateTrip: (input: EditTripInput, message: string | null) =>
      run(["trip", input], (d) => applyTrip(d, input), () => updateTrip(id, input, { title: data.trip.title, route: data.trip.route }), message),

    savePoint: (input: PointInput, message: string | null, pay?: PointPayInput | null) =>
      run(["point", input, pay], (before) => {
        const d = pay === undefined ? before : withPointPayment(before, input, pay);
        return d.points.some((p) => p.id === input.id) ? { ...d, points: d.points.map((p) => (p.id === input.id ? { ...p, ...input, travel: samePlace(p, input) ? p.travel : null } : p)) } : { ...d, points: [...d.points, { ...input, createdAt: new Date().toISOString() }] };
      }, () => savePoint(id, input, pay), message, !data.points.some((p) => p.id === input.id)),
    payPoint: (point: Pick<TripPoint, "id" | "title">, pay: PointPayInput | null, message: string | null) =>
      run(["pay point", point.id, pay], (d) => withPointPayment(d, point, pay), () => payPoint(id, point.id, pay), message),
    deletePoint: (pointId: string, keep: boolean, message: string | null) =>
      run(["point-", pointId, keep], (d) => ({
        ...d,
        points: d.points.filter((p) => p.id !== pointId),
        payments: d.payments.flatMap((p) => (p.pointId !== pointId ? p : keep ? { ...p, pointId: null } : [])),
      }), () => deletePoint(id, pointId, keep), message),
    movePoint: (pointId: string, to: MoveInput, message: string | null) => run(["move", pointId, to], patchPoint(pointId, to), () => movePoint(id, pointId, to), message),
    setPointCalendar: (pointId: string, on: boolean, message: string | null) => run(["cal", pointId, on], patchPoint(pointId, { inCalendar: on }), () => setPointCalendar(id, pointId, on), message),

    setTravel: (pointIds: string[], travel: Travel | null, message: string | null) =>
      run(["travel", pointIds, travel], (d) => ({ ...d, points: d.points.map((p) => (pointIds.includes(p.id) ? { ...p, travel } : p)) }), () => setTravel(id, pointIds, travel), message),

    saveBooking: (input: BookingInput, message: string | null) =>
      run(["booking", input], (d) => applyBooking(d, input), () => saveBooking(id, input), message, !data.bookings.some((b) => b.id === input.id)),
    deleteBooking: (bookingId: string, keep: boolean, message: string | null) =>
      run(["booking-", bookingId, keep], (d) => ({
        ...d,
        bookings: d.bookings.filter((b) => b.id !== bookingId),
        payments: d.payments.flatMap((p) => (p.bookingId !== bookingId ? p : keep ? { ...p, bookingId: null, cancelled: true } : [])),
      }), () => deleteBooking(id, bookingId, keep), message),
    payBooking: (bookingId: string, message: string | null) =>
      run(["pay", bookingId], (d) => {
        const b = d.bookings.find((x) => x.id === bookingId);
        if (!b) return d;
        const { gross, left } = bookingMoney(b, d.trip.people, d.payments);
        if (left === 0) return d;
        const ownPayments = d.payments.filter((p) => p.bookingId === bookingId);
        const pay = { mode: "paid" as const, date: page.today, deposit: 0 };
        return { ...d, payments: [...d.payments.filter((p) => p.bookingId !== bookingId), ...nextPayments(b, ownPayments, gross, pay, () => crypto.randomUUID(), new Date().toISOString())] };
      }, () => payBooking(id, bookingId), message),
    refundBooking: (bookingId: string, input: RefundInput, message: string | null) =>
      run(["refund", bookingId, input], (d) => {
        const b = d.bookings.find((x) => x.id === bookingId);
        return b ? { ...d, payments: [...d.payments, withCreatedAt({ id: input.id, bookingId, amount: -input.amount, date: page.today, description: `${bookingName(b.title)}, zwrot` })] } : d;
      }, () => refundBooking(id, bookingId, input), message),
    setBookingCalendar: (bookingId: string, on: boolean, message: string | null) =>
      run(["bcal", bookingId, on], (d) => ({ ...d, bookings: d.bookings.map((b) => (b.id === bookingId ? { ...b, inCalendar: on } : b)) }), () => setBookingCalendar(id, bookingId, on), message),

    addExpense: (input: ExpenseInput, message: string | null) =>
      run(["expense", input], (d) => ({
        ...d,
        payments: [...d.payments, withCreatedAt({ id: input.id, bookingId: null, amount: input.amount, date: input.date ?? page.today, description: input.description })],
      }), () => addTripExpense(id, input), message, true),
    deleteExpense: (paymentId: string, message: string | null) =>
      run(["expense-", paymentId], (d) => ({ ...d, payments: d.payments.filter((p) => p.id !== paymentId) }), () => deleteTripExpense(id, paymentId), message),

    toggleItem: (itemId: string, done: boolean, message: string | null = null) =>
      run(["item", itemId, done], (d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, done } : i)) }), () => toggleItem(id, itemId, done), message),
    addItem: (grp: PackGroup, title: string, message: string | null = null) => {
      const item = { id: crypto.randomUUID(), grp, title: title.trim() };
      run(["item+", grp, title], (d) => ({ ...d, items: [...d.items, { ...item, done: false, fromTemplate: false, position: 2000 }] }), () => addItem(id, item), message, true);
    },
    uncheckItems: (message: string | null) => run(["uncheck"], (d) => ({ ...d, items: d.items.map((i) => ({ ...i, done: false })) }), () => uncheckItems(id), message),
    markPackingSeen: () => run(["seen"], (d) => ({ ...d, trip: { ...d.trip, packingSeen: true } }), () => markPackingSeen(id), null),
  };
}
