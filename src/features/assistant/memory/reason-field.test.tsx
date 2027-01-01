import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ saveGoal: vi.fn() }));
const { toast, ask } = vi.hoisted(() => ({ toast: { error: vi.fn() }, ask: { value: null as object | null } }));
vi.mock("../actions", () => actions);
vi.mock("../ask/ask-provider", () => ({ useAsk: () => ask.value }));
vi.mock("sonner", () => ({ toast }));

import { HealthProvider } from "@/features/health/health-gate";
import { ReasonField, saveReason } from "./reason-field";

const HABIT = { text: "Czytanie", area: "habits", linkKind: "habit", linkId: "h1", targetOn: null } as const;
beforeEach(() => {
  vi.resetAllMocks();
  ask.value = { inClaude: false };
});

it("is shown only with the assistant and the consent to health data", () => {
  const field = (health: boolean) => (
    <HealthProvider value={health}>
      <ReasonField value="" onChange={() => {}} />
    </HealthProvider>
  );
  const { rerender } = render(field(true));
  expect(screen.getByLabelText(/Po co Ci to/)).toBeInTheDocument();
  rerender(field(false));
  expect(screen.queryByRole("textbox")).toBeNull();
  ask.value = { inClaude: true };
  rerender(field(true));
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("an empty reason saves no goal, and a failure is told", async () => {
  expect(await saveReason({ ...HABIT, reason: "  " })).toBeNull();
  expect(actions.saveGoal).not.toHaveBeenCalled();
  actions.saveGoal.mockResolvedValue({ ok: false, message: "Pełno." });
  expect(await saveReason({ ...HABIT, reason: "Dla spokoju" })).toBeNull();
  expect(toast.error).toHaveBeenCalledWith("Powód się nie zapisał. Pełno.");
});
