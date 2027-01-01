import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ saveSleepLog: vi.fn(), deleteSleepLog: vi.fn() }));
const { toast } = vi.hoisted(() => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("./actions", () => actions);
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { clearSaves } from "@/lib/saves";
import type { SleepLog } from "./sleep";
import { SleepDialog } from "./sleep-dialog";

const MONDAY: SleepLog = {
  date: "2026-11-16",
  sleptAt: "22:30",
  wokeAt: "06:30",
  minutes: null,
  wakeups: null,
  feeling: 5,
  tags: ["Trening"],
  note: "późny bieg",
};

function renderDialog(props: Partial<Parameters<typeof SleepDialog>[0]> = {}) {
  const onOpenChange = vi.fn();
  render(
    <SleepDialog open onOpenChange={onOpenChange} date="2026-11-17" logs={[MONDAY]} goalMin={450} clock="24" today="2026-11-17" {...props} />,
  );
  return { onOpenChange, u: userEvent.setup() };
}
const next = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "Dalej" }));
const back = (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole("button", { name: "← Wstecz" }));
const clickUndo = () => toast.mock.lastCall?.[1].action.onClick();

beforeEach(() => {
  vi.clearAllMocks();
  clearSaves();
  for (const a of Object.values(actions)) a.mockResolvedValue({ ok: true });
});

describe("SleepDialog", () => {
  it("the undo after the first sleep entry deletes it", async () => {
    const { u, onOpenChange } = renderDialog();
    await next(u);
    await u.click(screen.getByRole("button", { name: "Zapisz sen" }));
    expect(actions.saveSleepLog).toHaveBeenCalledWith({
      date: "2026-11-17",
      sleptAt: "23:30",
      wokeAt: "07:00",
      minutes: null,
      feeling: null,
      tags: [],
      note: null,
      wakeups: 0,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await clickUndo();
    expect(actions.deleteSleepLog).toHaveBeenCalledWith("2026-11-17");
  });

  it("changing the night loads its saved entry and keeps the note, and the undo returns the previous entry", async () => {
    const { u } = renderDialog();
    await u.click(screen.getByRole("radio", { name: /16\.11/ }));
    expect(screen.getByLabelText("Zaśnięcie")).toHaveValue("22:30");
    await u.click(screen.getByRole("button", { name: "Pobudka: 15 minut później" }));
    await next(u);
    expect(screen.getByLabelText(/Notatka/)).toHaveValue("późny bieg");
    expect(screen.getByRole("button", { name: "Trening wieczorem" })).toHaveAttribute("aria-pressed", "true");
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    // Wakeups were not given and nobody touched them: still not given, not 0
    expect(actions.saveSleepLog).toHaveBeenCalledWith({ ...MONDAY, wokeAt: "06:45" });
    await clickUndo();
    expect(actions.saveSleepLog).toHaveBeenLastCalledWith(MONDAY);
    expect(actions.deleteSleepLog).not.toHaveBeenCalled();
  });

  it("unsaved changes of a night come back on returning to it, and saving another night does not include them", async () => {
    const { u } = renderDialog();
    await next(u);
    await u.type(screen.getByLabelText(/Notatka/), "burza");
    await u.click(screen.getByRole("button", { name: "Stres" }));
    await back(u);
    await u.click(screen.getByRole("radio", { name: /16\.11/ }));
    await next(u);
    expect(screen.getByLabelText(/Notatka/)).toHaveValue("późny bieg");
    await back(u);
    await u.click(screen.getByRole("radio", { name: /17\.11/ }));
    await next(u);
    expect(screen.getByLabelText(/Notatka/)).toHaveValue("burza");
    expect(screen.getByRole("button", { name: "Stres" })).toHaveAttribute("aria-pressed", "true");
    await back(u);
    await u.click(screen.getByRole("radio", { name: /16\.11/ }));
    await next(u);
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(actions.saveSleepLog).toHaveBeenCalledWith(MONDAY);
  });

  it("moving between nights without an entry carries the entered values to the new night", async () => {
    const { u } = renderDialog();
    await next(u);
    await u.type(screen.getByLabelText(/Notatka/), "burza");
    await back(u);
    await u.click(screen.getByRole("radio", { name: /15\.11/ }));
    await next(u);
    expect(screen.getByLabelText(/Notatka/)).toHaveValue("burza");
    await u.click(screen.getByRole("button", { name: "Zapisz sen" }));
    expect(actions.saveSleepLog).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-15", note: "burza" }));
  });

  it("25:00 and equal times block the next step", async () => {
    const { u } = renderDialog();
    const sleptField = screen.getByLabelText("Zaśnięcie");
    for (const bad of ["25:00", "07:00"]) {
      await u.clear(sleptField);
      await u.type(sleptField, bad);
      // Not announced while typing, only after an attempt to save
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await next(u);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(sleptField).toBeInTheDocument();
    }
  });

  it("Enter goes to the second step and does not choose a feeling there", async () => {
    const { u } = renderDialog();
    await u.type(screen.getByLabelText("Pobudka"), "{Enter}{Enter}");
    for (const feeling of screen.getAllByRole("radio")) expect(feeling).not.toBeChecked();
  });

  it("editing an entry is one dialog without steps", async () => {
    const { u } = renderDialog({ date: "2026-11-16" });
    expect(screen.getByLabelText("Zaśnięcie")).toHaveValue("22:30");
    await u.clear(screen.getByLabelText(/Notatka/));
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(actions.saveSleepLog).toHaveBeenCalledWith({ ...MONDAY, note: null });
  });

  it("a night with only a length keeps it, and gets hours only when somebody types both", async () => {
    const night: SleepLog = { ...MONDAY, sleptAt: null, wokeAt: null, minutes: 420 };
    const { u } = renderDialog({ date: night.date, logs: [night] });
    expect(screen.getByLabelText("Ile trwał sen")).toHaveValue("7:00");
    await u.type(screen.getByLabelText(/Notatka/), "!");
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(actions.saveSleepLog).toHaveBeenLastCalledWith({ ...night, note: "późny bieg!" });
    await u.click(screen.getByRole("radio", { name: "Godziny" }));
    expect(screen.getByLabelText("Zaśnięcie")).toHaveValue("");
    await u.type(screen.getByLabelText("Zaśnięcie"), "23:00");
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(actions.saveSleepLog).toHaveBeenCalledTimes(1);
    await u.type(screen.getByLabelText("Pobudka"), "06:00");
    await u.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
    expect(actions.saveSleepLog).toHaveBeenLastCalledWith(expect.objectContaining({ sleptAt: "23:00", wokeAt: "06:00", minutes: null }));
  });

  it("a new night can be only a length, which starts from the hours already given", async () => {
    const { u } = renderDialog();
    await u.click(screen.getByRole("radio", { name: "Sama długość" }));
    const lengthField = screen.getByLabelText("Ile trwał sen");
    expect(lengthField).toHaveValue("7:30");
    await u.click(screen.getByRole("button", { name: "Ile trwał sen: 15 minut mniej" }));
    expect(lengthField).toHaveValue("7:15");
    for (const bad of ["0:00", "24:00", "siedem"]) {
      await u.clear(lengthField);
      await u.type(lengthField, bad);
      await next(u);
      expect(screen.getByRole("alert")).toBeInTheDocument();
    }
    await u.clear(lengthField);
    await u.type(lengthField, "7:00");
    await next(u);
    await u.click(screen.getByRole("button", { name: "Zapisz sen" }));
    expect(actions.saveSleepLog).toHaveBeenCalledWith(expect.objectContaining({ sleptAt: null, wokeAt: null, minutes: 420 }));
  });

  it("an older night has a fourth button, and sleep across midnight counts towards the profile goal", async () => {
    const { u } = renderDialog({ date: "2026-11-05" });
    expect(screen.getAllByRole("radio", { name: /\d+\.\d+/ })).toHaveLength(4);
    expect(screen.getByText(/osiągnięty/)).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: "Zaśnięcie: 15 minut później" }));
    expect(screen.getByText(/0:15 h do celu/)).toBeInTheDocument();
  });

  it("closes before the server answers, and after an error \"Ponów\" sends the same entry", async () => {
    let respond!: (result: null) => void;
    actions.saveSleepLog.mockReturnValueOnce(new Promise((r) => (respond = r)));
    const { u, onOpenChange } = renderDialog();
    await next(u);
    await u.click(screen.getByRole("button", { name: "Zapisz sen" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    respond(null);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast).not.toHaveBeenCalled();
    toast.error.mock.lastCall![1].action.onClick();
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(actions.saveSleepLog.mock.calls[1]).toEqual(actions.saveSleepLog.mock.calls[0]);
  });
});
