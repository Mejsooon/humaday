import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  saveRun: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("./actions", () => ({ saveRun: m.saveRun }));

import { clearSaves } from "@/lib/saves";
import type { SportItem } from "./model";
import { RunResultDialog } from "./run-result-dialog";
import { run, sportData } from "./sport-test-data";

const PLAN: Partial<SportItem> = {
  title: "Bieg 10 km",
  planned: true,
  startMin: 960,
  durationMin: 55,
  distanceKm: 10,
  note: "nad rzeką",
  startLocal: "2026-11-17T16:00:00",
  endLocal: "2026-11-17T16:55:00",
};
function renderDialog(changes: Partial<SportItem> = {}, mode: "save" | "done" = "save") {
  const onClose = vi.fn();
  render(<RunResultDialog item={run("b1", "2026-11-17", { ...PLAN, ...changes })} mode={mode} data={sportData()} onClose={onClose} />);
  return { onClose };
}
const next = () => userEvent.click(screen.getByRole("button", { name: "Dalej" }));
const durationField = () => screen.getByRole("textbox", { name: "Czas biegu" });
const distanceField = () => screen.getByRole("textbox", { name: "Dystans w kilometrach" });

beforeEach(() => {
  vi.clearAllMocks();
  clearSaves();
  m.saveRun.mockResolvedValue({ ok: true, id: "b1" });
});

describe("RunResultDialog", () => {
  it("a result before the planned day is saved today, at the start typed in", async () => {
    render(
      <RunResultDialog
        item={run("b1", "2026-11-21", { ...PLAN, startLocal: "2026-11-21T16:00:00", endLocal: "2026-11-21T16:55:00" })}
        mode="save"
        data={sportData()}
        onClose={vi.fn()}
      />,
    );
    const start = screen.getByRole("textbox", { name: "Start" });
    await userEvent.clear(start);
    await userEvent.type(start, "7");
    await next();
    expect(screen.getByRole("alert")).toHaveTextContent("Godzina startu jako gg:mm");
    await userEvent.type(start, ":30");
    await next();
    await userEvent.click(screen.getByRole("radio", { name: "6" }));
    await userEvent.click(screen.getByRole("button", { name: "Zapisz wynik" }));
    expect(m.saveRun).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-17", start: "07:30", durationS: 3300 }));
  });

  it("a result of 57:20 over 10 km with a plan of 55:00 shows slower and saves the feeling", async () => {
    const { onClose } = renderDialog();
    expect(durationField()).toHaveValue("55:00");
    expect(screen.getByText("jak w planie")).toBeInTheDocument();
    await userEvent.clear(durationField());
    await userEvent.type(durationField(), "57:20");
    expect(screen.getByText("wolniej o 14 s")).toBeInTheDocument();
    await next();
    await userEvent.click(screen.getByRole("radio", { name: "Świetnie" }));
    await userEvent.click(screen.getByRole("button", { name: "Zapisz wynik" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Wybierz trudność, żeby zapisać trening.");
    expect(m.saveRun).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("radio", { name: "7" }));
    await userEvent.click(screen.getByRole("button", { name: "Zapisz wynik" }));
    expect(m.saveRun).toHaveBeenCalledWith({
      id: "b1", kind: "easy", date: "2026-11-17", start: "16:00", distanceKm: 10, durationS: 3440,
      difficulty: 7, note: "nad rzeką", showInCalendar: true, plannedMin: null, feeling: "great",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("\"Krótsza trasa\" gives 80% of the distance and a proportional time", async () => {
    renderDialog();
    await userEvent.click(screen.getByRole("button", { name: "Krótsza trasa" }));
    expect(distanceField()).toHaveValue("8");
    expect(durationField()).toHaveValue("44:00");
    await userEvent.click(screen.getByRole("button", { name: "Zgodnie z planem" }));
    expect(distanceField()).toHaveValue("10");
    expect(durationField()).toHaveValue("55:00");
  });

  it("an older plan without an end shows only the distance, without a pace", async () => {
    renderDialog({ endLocal: null, durationMin: 60 });
    expect(durationField()).toHaveValue("");
    await next();
    expect(screen.getByRole("dialog", { name: "Jaki wynik?" })).toBeInTheDocument();
    await userEvent.type(durationField(), "57:20");
    expect(screen.queryByText(/w planie|wolniej|szybciej/)).toBeNull();
  });
});
