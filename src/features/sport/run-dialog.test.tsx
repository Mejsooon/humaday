import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  saveRun: vi.fn(),
  undoSession: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("./actions", () => ({ saveRun: m.saveRun }));
vi.mock("./session-actions", () => ({ undoSession: m.undoSession }));

import { clearSaves } from "@/lib/saves";
import { RunDialog } from "./run-dialog";
import { run, sportData } from "./sport-test-data";

const { profile, today } = sportData();
const SAVED = run("b1", today, { distanceKm: 8, durationS: 2760, difficulty: 5 });

function renderDialog(changes: Partial<Parameters<typeof RunDialog>[0]> = {}) {
  const onClose = vi.fn();
  render(<RunDialog item={SAVED} date={today} start="07:30" today={today} profile={profile} onClose={onClose} {...changes} />);
  return { onClose };
}
const fill = async (field: string, text: string) => {
  const p = screen.getByRole("textbox", { name: field });
  await userEvent.clear(p);
  if (text) await userEvent.type(p, text);
};
const undo = () => act(async () => m.toast.mock.calls.at(-1)![1].action.onClick());

beforeEach(() => {
  vi.clearAllMocks();
  clearSaves();
  m.saveRun.mockResolvedValue({ ok: true, id: "nowy" });
  m.undoSession.mockResolvedValue({ ok: true });
});

describe("RunDialog", () => {
  it("duration 45:5 and distance 0 show an error and do not save", async () => {
    renderDialog();
    await fill("Czas", "45:5");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Czas wpisz jako mm:ss");
    await fill("Czas", "45:52");
    await fill("Dystans", "0");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Dystans musi być między 0,1 a 100 km.");
    expect(m.saveRun).not.toHaveBeenCalled();
  });

  it("an edit shows the saved kcal, and after a change of distance counts from the weight on the day of the run", async () => {
    renderDialog({ item: run("b1", today, { distanceKm: 8, durationS: 2760, kcal: 650, weightKg: 80 }) });
    expect(screen.getByTestId("kcal")).toHaveTextContent("≈ 650");
    expect(screen.getByText("ponad spoczynek, waga 80 kg")).toBeInTheDocument();
    await fill("Dystans", "10");
    expect(screen.getByTestId("kcal")).toHaveTextContent("≈ 800");
  });

  it("an edit keeps the feeling and does not offer \"Cofnij\"", async () => {
    renderDialog({ item: run("b1", today, { distanceKm: 10, durationS: 3300, difficulty: 7, feeling: "great", note: "las", showInCalendar: false }) });
    await fill("Dystans", "11");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(m.saveRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b1", distanceKm: 11, durationS: 3300, difficulty: 7, feeling: "great", note: "las", showInCalendar: false }),
    );
    await waitFor(() => expect(m.toast).toHaveBeenCalled());
    expect(m.toast.mock.calls[0][1]?.action).toBeUndefined();
  });

  it("editing a plan sends the block length and changes it together with the distance", async () => {
    renderDialog({ item: run("b1", today, { planned: true, distanceKm: 10, durationMin: 55, endLocal: "2026-11-17T16:55:00" }) });
    await fill("Dystans", "12");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(m.saveRun).toHaveBeenCalledWith(expect.objectContaining({ id: "b1", distanceKm: 12, durationS: null, plannedMin: 66 }));
  });

  it("an unchanged distance over 100 km does not block an edit", async () => {
    renderDialog({ item: run("b1", today, { distanceKm: 120, durationS: 43200, difficulty: 9 }) });
    await fill("Notatka opcjonalnie", "ultra");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(m.saveRun).toHaveBeenCalledWith(expect.objectContaining({ distanceKm: 120, note: "ultra" }));
  });

  it("a result entered while editing a plan has \"Cofnij\", which gives the plan back", async () => {
    renderDialog({ item: run("b1", "2026-11-21", { planned: true, distanceKm: 10, startMin: 540, durationMin: 55, startLocal: "2026-11-21T09:00:00", endLocal: "2026-11-21T09:55:00" }), date: today });
    await fill("Czas", "50:00");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz bieg" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Wybierz trudność, żeby zapisać trening.");
    expect(m.saveRun).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "6" }));
    await userEvent.click(screen.getByRole("button", { name: "Zapisz bieg" }));
    await undo();
    expect(m.saveRun).toHaveBeenLastCalledWith(expect.objectContaining({ id: "b1", date: "2026-11-21", start: "09:00", durationS: null, plannedMin: 55 }));
    expect(m.undoSession).toHaveBeenCalledWith("b1", expect.objectContaining({ startLocal: "2026-11-21T09:00:00", endLocal: "2026-11-21T09:55:00" }));
  });

  it("a future date blocks a completed run and allows a plan", async () => {
    renderDialog({ date: "2026-11-20", item: run("b1", "2026-11-20", { planned: true, distanceKm: 8 }) });
    await fill("Czas", "45:52");
    expect(screen.getByRole("alert")).toHaveTextContent("Zrobiony trening nie może być w przyszłości.");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz bieg" }));
    expect(m.saveRun).not.toHaveBeenCalled();
    await fill("Czas", "");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(m.saveRun).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-20", durationS: null }));
  });

  it("the save waits for a deletion that has not been sent yet, and the dialog does not", async () => {
    let deleted: (r: boolean) => void = () => {};
    const { onClose } = renderDialog({ flush: () => new Promise<boolean>((r) => (deleted = r)) });
    await fill("Czas", "45:52");
    await userEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(onClose).toHaveBeenCalled();
    expect(m.saveRun).not.toHaveBeenCalled();
    await act(async () => deleted(true));
    expect(m.saveRun).toHaveBeenCalledWith(expect.objectContaining({ id: "b1", durationS: 2752 }));
  });
});
