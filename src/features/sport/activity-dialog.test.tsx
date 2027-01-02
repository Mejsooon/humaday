import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  saveActivity: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("./activity-actions", () => ({ saveActivity: m.saveActivity }));

import { clearSaves } from "@/lib/saves";
import { ActivityDialog } from "./activity-dialog";
import { run, sportData } from "./sport-test-data";

const { profile, today } = sportData();
const SAVED = run("t1", today, { kind: "other", runKind: null, title: "Tenis", durationS: 3600, difficulty: 5 });
function renderDialog(changes: Partial<Parameters<typeof ActivityDialog>[0]> = {}) {
  const onClose = vi.fn();
  render(<ActivityDialog item={SAVED} date={today} start="16:00" today={today} profile={profile} kinds={[]} shown="2026-11" onClose={onClose} {...changes} />);
  return { onClose };
}
const click = (name: string, role = "button") => userEvent.click(screen.getByRole(role, { name }));

beforeEach(() => {
  vi.clearAllMocks();
  clearSaves();
  m.saveActivity.mockResolvedValue({ ok: true, id: "a1" });
});

describe("ActivityDialog", () => {
  it("a future date blocks saving", async () => {
    renderDialog({ date: "2026-11-20" });
    await click("Zapisz zmiany");
    expect(screen.getByRole("alert")).toHaveTextContent("Zrobiony trening nie może być w przyszłości.");
    expect(m.saveActivity).not.toHaveBeenCalled();
  });

  it("an edit changes the sport and keeps the calendar choice", async () => {
    renderDialog({ item: { ...SAVED, showInCalendar: false } });
    await click("Rower", "radio");
    await userEvent.type(screen.getByRole("textbox", { name: "Dystans" }), "20");
    await click("Zapisz zmiany");
    expect(m.saveActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: "t1", kind: "Rower", done: true, durationS: 3600, distanceKm: 20, difficulty: 5, showInCalendar: false }),
    );
  });

  it("the result of a plan takes its duration from the block", async () => {
    const plan = run("r1", today, {
      kind: "other", title: "Rower", runKind: null, planned: true, startMin: 960, durationMin: 80, distanceKm: 25,
      startLocal: "2026-11-17T16:00:00", endLocal: "2026-11-17T17:20:00",
    });
    renderDialog({ item: plan });
    await click("Zapisz trening");
    expect(screen.getByRole("alert")).toHaveTextContent("Wybierz trudność, żeby zapisać trening.");
    expect(m.saveActivity).not.toHaveBeenCalled();
    await click("6", "radio");
    await click("Zapisz trening");
    expect(m.saveActivity).toHaveBeenCalledWith(expect.objectContaining({ id: "r1", kind: "Rower", done: true, durationS: 4800, distanceKm: 25 }));
  });
});
