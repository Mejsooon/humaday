import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { actions, toast } = vi.hoisted(() => ({
  actions: { toggleItem: vi.fn(), payBooking: vi.fn(), deletePoint: vi.fn(), updateTrip: vi.fn(), saveBooking: vi.fn() },
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./actions", () => ({
  addItem: vi.fn(), addTripExpense: vi.fn(), deleteBooking: vi.fn(), deleteTrip: vi.fn(), deleteTripExpense: vi.fn(), markPackingSeen: vi.fn(), movePoint: vi.fn(), refundBooking: vi.fn(), savePoint: vi.fn(),
  setBookingCalendar: vi.fn(), setPointCalendar: vi.fn(), uncheckItems: vi.fn(), ...actions,
}));

import { LIMIT_EVENT } from "@/features/plan/limits";
import { clearSaves } from "@/lib/saves";
import { tripBudget } from "./model";
import { lisbon, tripPage } from "./test-data";
import { useTripSave } from "./use-trip-save";

beforeEach(() => {
  clearSaves();
  vi.resetAllMocks();
});
const PAGE = tripPage();
const renderSave = (page = PAGE) => renderHook(() => useTripSave(page));
const retry = () => (toast.error.mock.lastCall![1] as { action: { onClick: () => void } }).action.onClick();

function holdBack(action: ReturnType<typeof vi.fn>, result: unknown = { ok: true }) {
  const release: (() => void)[] = [];
  action.mockImplementation(() => new Promise((ok) => release.push(() => ok(result))));
  return release;
}

it("a payment shows at once and stays after the answer, without a message", async () => {
  const release = holdBack(actions.payBooking);
  const { result } = renderSave();
  await act(async () => result.current.payBooking("lis-casa"));
  expect(tripBudget(result.current.data)).toMatchObject({ due: 20000, paid: 176900 + 62000, total: 297300 });
  await act(async () => release[0]());
  expect(tripBudget(result.current.data).due).toBe(20000);
  expect(toast).not.toHaveBeenCalled();
});

it("a second click on the same thing is dropped, and check – uncheck – check are saved in order", async () => {
  const release = holdBack(actions.toggleItem);
  const { result } = renderSave();
  await act(async () => {
    for (const done of [true, true, false, true]) void result.current.toggleItem("lis-i5", done);
  });
  for (let i = 0; i < 3; i++) await act(async () => release[i]());
  expect(actions.toggleItem.mock.calls.map((a) => a[2])).toEqual([true, false, true]);
});

it("a failed save reverts the change on screen and says why", async () => {
  const release = holdBack(actions.deletePoint, { ok: false, message: "Nie ma już takiego punktu planu." });
  const { result } = renderSave();
  await act(async () => result.current.deletePoint("lis-p1", false));
  expect(result.current.data.points.some((p) => p.id === "lis-p1")).toBe(false);
  await act(async () => release[0]());
  expect(toast.error).toHaveBeenCalledWith("Nie ma już takiego punktu planu.", expect.anything());
  expect(result.current.data.points.some((p) => p.id === "lis-p1")).toBe(true);
});

it("the Free plan limit opens the shared dialog", async () => {
  const limit = { ok: false, message: "Masz już 3 z 3 zaplanowanych podróży", limit: "trips" };
  const opened = vi.fn();
  const onLimit = (e: Event) => opened((e as CustomEvent).detail);
  window.addEventListener(LIMIT_EVENT, onLimit);
  const { result } = renderSave();
  const { trip } = lisbon();

  actions.updateTrip.mockResolvedValueOnce(limit);
  await act(async () => result.current.updateTrip({ ...trip, color: "#c2410c", end: "2027-02-20", template: null, dropPoints: false }));
  expect(opened).toHaveBeenCalledExactlyOnceWith("trips");
  window.removeEventListener(LIMIT_EVENT, onLimit);
});

it("changing the template keeps checked items, and shortening takes the points of the cut days", async () => {
  holdBack(actions.updateTrip);
  const { result } = renderSave();
  const { trip } = lisbon();
  await act(async () => result.current.updateTrip({ ...trip, color: "#c2410c", end: "2027-02-14", template: "beach", dropPoints: true }));
  const titles = result.current.data.items.map((i) => i.title);
  expect(titles.filter((t) => t === "Paszport")).toHaveLength(1);
  expect([titles.includes("Wygodne buty"), titles.includes("Sweter"), titles.includes("Klapki")]).toEqual([true, false, true]);
  expect(Math.max(...result.current.data.points.map((p) => p.day))).toBe(3);
});

it("a new booking has the id the database will save it under from the start", async () => {
  holdBack(actions.saveBooking);
  const { result } = renderSave();
  const base = lisbon().bookings[1];
  const newBooking = { ...base, id: "from-browser", pay: { mode: "paid" as const, date: "2026-11-17", deposit: 0 } };
  await act(async () => result.current.saveBooking(newBooking));
  expect(result.current.data.bookings.at(-1)?.id).toBe("from-browser");
  expect(result.current.data.payments.at(-1)?.bookingId).toBe("from-browser");
  expect(actions.saveBooking).toHaveBeenCalledWith("lis", newBooking);
});

it("a change whose screen was left is still there on the next one, and after an error \"Ponów\" sends it again", async () => {
  const release = holdBack(actions.payBooking, { ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." });
  const first = renderSave();
  await act(async () => first.result.current.payBooking("lis-casa"));
  first.unmount();
  const { result } = renderSave(tripPage());
  expect(tripBudget(result.current.data).due).toBe(20000);
  await act(async () => release[0]());
  expect(tripBudget(result.current.data).due).toBe(82000);
  actions.payBooking.mockResolvedValue({ ok: true });
  await act(async () => retry());
  expect(tripBudget(result.current.data).due).toBe(20000);
});

it("a refused addition leaves the other changes of the trip alone", async () => {
  const release = holdBack(actions.saveBooking, { ok: false, message: "Tego dnia już nie ma w wyjeździe." });
  actions.toggleItem.mockResolvedValue({ ok: true });
  const { result } = renderSave();
  const booking = { ...PAGE.data.bookings[0], id: "new", pay: { mode: "due", date: "2027-02-01", deposit: 0 } } as unknown as Parameters<typeof result.current.saveBooking>[0];
  const done = !PAGE.data.items.find((i) => i.id === "lis-i5")!.done;
  await act(async () => {
    result.current.saveBooking(booking);
    result.current.toggleItem("lis-i5", done);
  });
  await act(async () => release[0]());
  expect(actions.toggleItem).toHaveBeenCalled();
  expect(result.current.data.items.find((i) => i.id === "lis-i5")!.done).toBe(done);
  expect(result.current.data.bookings.some((b) => b.id === "new")).toBe(false);
});
