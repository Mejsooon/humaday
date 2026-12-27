import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ saveGoal: vi.fn(), editMemory: vi.fn(), forgetMemory: vi.fn(), forgetMemories: vi.fn(), restoreMemories: vi.fn() }));
vi.mock("@/features/assistant/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/ustawienia/asystent" }));

import type { MemoryView } from "@/features/assistant/memory/memory-store";
import { HealthProvider } from "@/features/health/health-gate";
import { AssistantGoals } from "./assistant-goals";

const goal = (id: string, text: string, o: Partial<MemoryView> = {}): MemoryView => ({ id, text, messageId: null, conversationId: null, conversationTitle: null, createdAt: "2026-11-13T10:00:00Z", kind: "goal", origin: "settings", ...o });
const RUN = goal("a", "Start na 10 km", { area: "sport", reason: "Chcę biegać", targetOn: "2027-03-14" });
const CAMERA = goal("b", "Nowy aparat", { area: "money", linkKind: "account", linkId: "acc", targetAmount: 4500, isMain: true });
const LINKS = { linked: { b: { name: "Oszczędności", balance: 2600 } }, options: { account: [{ id: "acc", name: "Oszczędności" }] }, weekStart: "mon" as const };
const card = (o: Partial<Parameters<typeof AssistantGoals>[0]> = {}, health = true) => (
  <HealthProvider value={health}>
    <AssistantGoals goals={[RUN, CAMERA]} links={LINKS} total={2} isOn allowed={["sport", "money"]} clock={{ timezone: "Europe/Warsaw", today: "2026-11-17" }} {...o} />
  </HealthProvider>
);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  for (const action of Object.values(actions)) action.mockResolvedValue({ ok: true });
});

it("shows the main goal first, with what is on the account", () => {
  render(card());
  expect(screen.getAllByRole("button", { name: /^Popraw/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Popraw: Nowy aparat", "Popraw: Start na 10 km"]);
  expect(screen.getByText(/2600 z 4500 zł na koncie „Oszczędności”/)).toBeInTheDocument();
});

it("says when a goal is not used, because its module cannot be read", () => {
  render(card({ allowed: ["money"] }));
  expect(screen.getByText(/nieużywany, bo asystent nie może czytać/)).toBeInTheDocument();
});

it("a new goal needs only the first field", async () => {
  render(card());
  await press("Dodaj cel");
  const dialog = within(screen.getByRole("dialog", { name: "Nowy cel" }));
  expect(dialog.getByRole("button", { name: "Zapisz" })).toBeDisabled();
  await userEvent.type(dialog.getByLabelText("Co chcesz osiągnąć?"), "Czytać więcej");
  await press("Zapisz");
  expect(actions.saveGoal).toHaveBeenCalledExactlyOnceWith(null, { text: "Czytać więcej", reason: "", area: null, linkKind: null, linkId: null, targetOn: null, targetAmount: null, isMain: false });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("a correction keeps the link and reads the amount with a comma", async () => {
  render(card());
  await press("Popraw: Nowy aparat");
  const amount = screen.getByLabelText("Kwota w zł");
  await userEvent.clear(amount);
  await userEvent.type(amount, "zero");
  expect(screen.getByRole("button", { name: "Zapisz" })).toBeDisabled();
  await userEvent.clear(amount);
  await userEvent.type(amount, "5 000,50");
  await press("Zapisz");
  expect(actions.saveGoal).toHaveBeenCalledExactlyOnceWith("b", expect.objectContaining({ linkKind: "account", linkId: "acc", targetAmount: 5000.5, isMain: true }));
});

it("a failed save keeps the dialog with what was typed", async () => {
  actions.saveGoal.mockResolvedValue({ ok: false, message: "Nie udało się." });
  render(card());
  await press("Dodaj cel");
  await userEvent.type(screen.getByLabelText("Co chcesz osiągnąć?"), "Czytać");
  await press("Zapisz");
  expect(screen.getByRole("alert")).toHaveTextContent("Nie udało się.");
  expect(screen.getByLabelText("Co chcesz osiągnąć?")).toHaveValue("Czytać");
});

it("without the consent to health data nothing is added, but a goal can be forgotten and brought back", async () => {
  render(card({}, false));
  expect(screen.getByRole("button", { name: "Dodaj cel" })).toBeDisabled();
  await press("Zapomnij: Start na 10 km");
  expect(actions.forgetMemory).toHaveBeenCalledExactlyOnceWith("a");
  await press("Cofnij: Start na 10 km");
  expect(actions.restoreMemories).toHaveBeenCalledExactlyOnceWith([RUN]);
});
