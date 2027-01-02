"use client";

import { useMemo, useRef } from "react";

import { save, useSaves } from "@/lib/saves";
import {
  addItem,
  addPlannedExpense,
  addTripExpense,
  deleteBooking,
  deletePlannedExpense,
  deletePoint,
  deleteTrip,
  deleteTripExpense,
  markPackingSeen,
  movePoint,
  payBooking,
  payPlannedExpense,
  payPoint,
  refundBooking,
  saveBooking,
  savePoint,
  setBookingCalendar,
  setPointCalendar,
  setTravel,
  toggleItem,
  uncheckItems,
  updateTrip,
  type TripResult,
} from "./actions";
import { bookingMoney, bookingName, lostPoints, nextPayments, nights, samePlace, tripSummary, withStayLegs, type PlannedExpense, type RouteLeg, type TravelData, type TripData, type TripPage, type TripPayment, type TripPoint, type TripSummary } from "./model";
import { templateItems, type PackGroup } from "./packing";
import type { Travel } from "./routes";
import type { BookingInput, EditTripInput, ExpenseInput, ExpensePayInput, MoveInput, PlannedExpenseInput, PointInput, PointPayInput, RefundInput } from "./schemas";

// The data of every screen is a list of trips: all of them, or the one the screen shows
const SCOPE = "travel";

// The list of trips with changes that are still being saved
export function useTrips({ trips, today }: Pick<TravelData, "trips" | "today">): TripSummary[] {
  const shown = useTripData(trips, trips);
  return useMemo(() => (shown === trips ? trips : shown.map((t) => tripSummary(t, today))), [shown, trips, today]);
}

export function removeTrip(id: string) {
  void save({
    scope: SCOPE,
    key: id,
    deletes: true,
    change: (trips: TripData[]) => trips.filter((t) => t.trip.id !== id),
    send: () => deleteTrip(id),
  });
}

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

// One change of a trip. A refused addition must not take the other changes of the trip with it, so none `creates`.
export function saveTripChange(before: TripData, patch: (d: TripData) => TripData, send: () => Promise<TripResult>, deletes = false): Promise<boolean> {
  const { id } = before.trip;
  return save({
    scope: SCOPE,
    key: id,
    deletes,
    change: (trips: TripData[]) => trips.map((t) => (t.trip.id === id ? patch(t) : t)),
    send,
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

  function run(action: unknown[], patch: (d: TripData) => TripData, send: () => Promise<TripResult>, deletes = false) {
    const actionKey = JSON.stringify(action);
    if (lastAction.current === actionKey) return;
    lastAction.current = actionKey;
    void saveTripChange(data, patch, send, deletes).then(() => {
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

  const withoutPlanned = (d: TripData, expenseId: string): TripData => ({
    ...d,
    expenses: d.expenses.filter((e) => e.id !== expenseId),
    payments: d.payments.map((p) => (p.expenseId === expenseId ? { ...p, expenseId: null } : p)),
  });

  return {
    data,

    updateTrip: (input: EditTripInput) =>
      run(["trip", input], (d) => applyTrip(d, input), () => updateTrip(id, input, { title: data.trip.title, route: data.trip.route })),

    savePoint: (input: PointInput, pay?: PointPayInput | null) =>
      run(["point", input, pay], (before) => {
        const d = pay === undefined ? before : withPointPayment(before, input, pay);
        return d.points.some((p) => p.id === input.id) ? { ...d, points: d.points.map((p) => (p.id === input.id ? { ...p, ...input, travel: samePlace(p, input) ? p.travel : null } : p)) } : { ...d, points: [...d.points, { ...input, createdAt: new Date().toISOString() }] };
      }, () => savePoint(id, input, pay)),
    payPoint: (point: Pick<TripPoint, "id" | "title">, pay: PointPayInput | null) =>
      run(["pay point", point.id, pay], (d) => withPointPayment(d, point, pay), () => payPoint(id, point.id, pay)),
    deletePoint: (pointId: string, keep: boolean) =>
      run(["point-", pointId, keep], (d) => ({
        ...d,
        points: d.points.filter((p) => p.id !== pointId),
        payments: d.payments.flatMap((p) => (p.pointId !== pointId ? p : keep ? { ...p, pointId: null } : [])),
      }), () => deletePoint(id, pointId, keep), true),
    movePoint: (pointId: string, to: MoveInput) => run(["move", pointId, to], patchPoint(pointId, to), () => movePoint(id, pointId, to)),
    setPointCalendar: (pointId: string, on: boolean) => run(["cal", pointId, on], patchPoint(pointId, { inCalendar: on }), () => setPointCalendar(id, pointId, on)),

    setTravel: (legs: RouteLeg[], travel: Travel | null) => {
      const toStays = legs.filter((l) => l.pointId === null);
      const pointIds = legs.flatMap((l) => l.pointId ?? []);
      run(["travel", pointIds, toStays.map((l) => l.day), travel], (d) => withStayLegs({ ...d, points: d.points.map((p) => (pointIds.includes(p.id) ? { ...p, travel } : p)) }, toStays, (l) => ({ ...l, travel })), () => setTravel(id, pointIds, travel, toStays.map((l) => l.day)));
    },

    saveBooking: (input: BookingInput) =>
      run(["booking", input], (d) => applyBooking(d, input), () => saveBooking(id, input)),
    deleteBooking: (bookingId: string, keep: boolean) =>
      run(["booking-", bookingId, keep], (d) => ({
        ...d,
        bookings: d.bookings.filter((b) => b.id !== bookingId),
        payments: d.payments.flatMap((p) => (p.bookingId !== bookingId ? p : keep ? { ...p, bookingId: null, cancelled: true } : [])),
      }), () => deleteBooking(id, bookingId, keep), true),
    payBooking: (bookingId: string) =>
      run(["pay", bookingId], (d) => {
        const b = d.bookings.find((x) => x.id === bookingId);
        if (!b) return d;
        const { gross, left } = bookingMoney(b, d.trip.people, d.payments);
        if (left === 0) return d;
        const ownPayments = d.payments.filter((p) => p.bookingId === bookingId);
        const pay = { mode: "paid" as const, date: page.today, deposit: 0 };
        return { ...d, payments: [...d.payments.filter((p) => p.bookingId !== bookingId), ...nextPayments(b, ownPayments, gross, pay, () => crypto.randomUUID(), new Date().toISOString())] };
      }, () => payBooking(id, bookingId)),
    refundBooking: (bookingId: string, input: RefundInput) =>
      run(["refund", bookingId, input], (d) => {
        const b = d.bookings.find((x) => x.id === bookingId);
        return b ? { ...d, payments: [...d.payments, withCreatedAt({ id: input.id, bookingId, amount: -input.amount, date: page.today, description: `${bookingName(b.title)}, zwrot` })] } : d;
      }, () => refundBooking(id, bookingId, input)),
    setBookingCalendar: (bookingId: string, on: boolean) =>
      run(["bcal", bookingId, on], (d) => ({ ...d, bookings: d.bookings.map((b) => (b.id === bookingId ? { ...b, inCalendar: on } : b)) }), () => setBookingCalendar(id, bookingId, on)),

    addExpense: (input: ExpenseInput) =>
      run(["expense", input], (d) => ({
        ...d,
        payments: [...d.payments, withCreatedAt({ id: input.id, bookingId: null, amount: input.amount, date: input.date ?? page.today, description: input.description })],
      }), () => addTripExpense(id, input)),
    addPlanned: (input: PlannedExpenseInput) =>
      run(["planned", input], (d) => ({ ...d, expenses: [...d.expenses, { ...input, createdAt: new Date().toISOString() }] }), () => addPlannedExpense(id, input)),
    payPlanned: (expense: PlannedExpense, pay: ExpensePayInput) =>
      run(["pay planned", expense.id, pay], (d) => {
        const payment = withCreatedAt({ id: pay.id, bookingId: null, expenseId: expense.id, amount: pay.amount, date: pay.date ?? page.today, description: expense.name });
        const paid = { ...d, payments: [...d.payments, payment] };
        return pay.isAll ? withoutPlanned(paid, expense.id) : paid;
      }, () => payPlannedExpense(id, expense.id, pay)),
    deletePlanned: (expenseId: string) => run(["planned-", expenseId], (d) => withoutPlanned(d, expenseId), () => deletePlannedExpense(id, expenseId), true),
    deleteExpense: (paymentId: string) =>
      run(["expense-", paymentId], (d) => ({ ...d, payments: d.payments.filter((p) => p.id !== paymentId) }), () => deleteTripExpense(id, paymentId), true),

    toggleItem: (itemId: string, done: boolean) =>
      run(["item", itemId, done], (d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, done } : i)) }), () => toggleItem(id, itemId, done)),
    addItem: (grp: PackGroup, title: string) => {
      const item = { id: crypto.randomUUID(), grp, title: title.trim() };
      run(["item+", grp, title], (d) => ({ ...d, items: [...d.items, { ...item, done: false, fromTemplate: false, position: 2000 }] }), () => addItem(id, item));
    },
    uncheckItems: () => run(["uncheck"], (d) => ({ ...d, items: d.items.map((i) => ({ ...i, done: false })) }), () => uncheckItems(id)),
    markPackingSeen: () => run(["seen"], (d) => ({ ...d, trip: { ...d.trip, packingSeen: true } }), () => markPackingSeen(id)),
  };
}
