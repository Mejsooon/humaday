import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ saveOnboardingStep: save }));
vi.mock("@/features/auth/actions", () => ({ signOut: vi.fn() }));
const address = vi.hoisted(() => ({ path: null as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => address.path }));

import { NO_ANSWERS, STEP, type OnboardingDraft, type Step } from "./model";
import { OnboardingWizard } from "./wizard";

const user = userEvent.setup({ pointerEventsCheck: 0 });
const EMPTY: OnboardingDraft = { name: "Mejson", goals: [], sports: [], blocks: [], habit: "", when: null, frequency: "daily", tone: "friend", about: NO_ANSWERS };
const show = (step: Step = 1, draft: Partial<OnboardingDraft> = {}, asksAbout = false) =>
  render(<OnboardingWizard step={step} reached={step} asksAbout={asksAbout} today="2026-12-16" nowMin={480} initialDraft={{ ...EMPTY, ...draft }} />);
const nextButton = () => screen.getByRole("button", { name: /^Dalej/ });
// The preview has the same names, so the search stays inside the wizard
const wizard = () => within(screen.getByRole("main"));

beforeEach(() => {
  vi.clearAllMocks();
  address.path = null;
  save.mockResolvedValue({ ok: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 8, 0));
});

test("goals: \"Dalej\" without a name and a goal says what is missing; then saves in the background", async () => {
  show(1, { name: "" });
  await user.click(nextButton());
  expect(screen.getByRole("alert")).toHaveTextContent("Wpisz imię");
  expect(save).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Mów mi"), "Mejson");
  await user.click(screen.getByRole("checkbox", { name: "Regularnie trenować" }));
  await user.click(screen.getByRole("button", { name: "Joga" }));
  await user.click(nextButton());
  expect(screen.getByRole("heading", { name: "Ułóż swój dzień" })).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalledWith(1, expect.objectContaining({ display_name: "Mejson", goals: ["train"], sports: ["Joga"] })));
});

test("the day: a click inserts a block, the keyboard moves and removes it, \"Dalej\" needs two", async () => {
  show(STEP.day, { goals: ["train"] });
  await user.click(wizard().getByRole("button", { name: /Spacer/ }));
  await user.click(nextButton());
  expect(screen.getByRole("heading", { name: "Ułóż swój dzień" })).toBeInTheDocument();
  await user.type(screen.getByLabelText("Własny blok: godzina i nazwa"), "12:00 obiad{Enter}");
  const lunch = wizard().getByRole("group", { name: /^Obiad, 12:00–13:00/ });
  fireEvent.keyDown(lunch, { key: "ArrowDown" });
  expect(wizard().getByRole("group", { name: /^Obiad, 12:15–13:15/ })).toBeInTheDocument();
  await user.click(nextButton());
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(2, {
      date: "2026-12-16",
      blocks: [
        { title: "Obiad", category: "Dom", start: 735, end: 795 },
        { title: "Spacer", category: "Zdrowie", start: 1020, end: 1050 },
      ],
    }),
  );
});

test("the evening plans tomorrow", async () => {
  vi.setSystemTime(new Date(2026, 11, 16, 21, 40));
  show(STEP.day, { goals: ["train"] });
  expect(await screen.findByRole("heading", { name: "Ułóż swoje jutro" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Pomiń na razie" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(2, { date: "2026-12-17", blocks: [] }));
});

test("the habit: a sentence from the choices, and the block's end time is saved together with the tone", async () => {
  show(STEP.habit, { goals: ["learn"], blocks: [{ id: "a", title: "Siłownia", category: "Sport", start: 1080, end: 1140 }] });
  await user.click(screen.getByRole("radio", { name: "Czytanie 20 min" }));
  await user.click(nextButton());
  expect(screen.getByRole("status")).toHaveTextContent("Wybierz, kiedy");
  await user.click(screen.getByRole("radio", { name: "po: Siłownia" }));
  expect(screen.getByText("Codziennie zaraz po bloku „Siłownia”: Czytanie 20 min.")).toBeInTheDocument();
  await user.click(nextButton());
  expect(save).not.toHaveBeenCalled();
  await user.click(screen.getByRole("radio", { name: /^Coach/ }));
  await user.click(screen.getByRole("button", { name: /^Zacznij dzień/ }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(3, { habit: { name: "Czytanie 20 min", time: 1140, frequency: "daily" }, tone: "coach" }));
});

test("a failed background save returns to the step that was not saved", async () => {
  save.mockResolvedValue({ ok: false, message: "Nie zapisano" });
  show(1, { name: "A", goals: ["sleep"] });
  await act(async () => fireEvent.click(nextButton()));
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie zapisano");
  expect(screen.getByRole("heading", { name: "Co chcesz ogarnąć?" })).toBeInTheDocument();
});

test("a day planned before 20:00 stays today after a refresh in the evening", async () => {
  vi.setSystemTime(new Date(2026, 11, 16, 21, 0));
  const blocks = [1, 2].map((i) => ({ id: String(i), title: `B${i}`, category: "Dom" as const, start: 1200 + i * 60, end: 1230 + i * 60 }));
  render(<OnboardingWizard step={STEP.day} reached={STEP.day} today="2026-12-16" nowMin={1260} savedDay="2026-12-16" initialDraft={{ ...EMPTY, goals: ["sleep"], blocks }} />);
  expect(screen.getByRole("heading", { name: "Ułóż swój dzień" })).toBeInTheDocument();
  await user.click(nextButton());
  await waitFor(() => expect(save).toHaveBeenCalledWith(2, expect.objectContaining({ date: "2026-12-16" })));
});

test("a redirect from the action is not a save error", async () => {
  save.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/dzis;307;" }));
  show(STEP.habit, { goals: ["sleep"], habit: "Woda 2 l", when: "rano" });
  await user.click(nextButton());
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Zacznij dzień/ })));
  expect(save).toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("answers about the person are saved only at the end, as corrected and without the removed ones", async () => {
  show(STEP.hard, { name: "Mejson", goals: ["learn"] }, true);
  await user.click(screen.getByRole("checkbox", { name: "Brakuje mi czasu" }));
  await user.click(screen.getByRole("checkbox", { name: "Odkładam na później" }));
  await user.click(nextButton());
  await user.type(screen.getByLabelText("Marzenie"), "Mały warsztat");
  await user.type(screen.getByLabelText(/^Co by Ci to dało/), "Spokój");
  await user.click(nextButton());
  for (const name of ["Spokój", "Niezależność"]) await user.click(screen.getByRole("checkbox", { name }));
  await user.type(screen.getByLabelText("Własna odpowiedź"), "Las");
  expect(screen.getByRole("checkbox", { name: "Praca i rozwój" })).toBeDisabled();
  await user.click(nextButton());
  await user.click(screen.getByRole("radio", { name: "Rano" }));
  await user.click(screen.getByRole("button", { name: "Niedziele" }));
  await user.click(nextButton());
  await user.click(screen.getByRole("button", { name: "Pomiń na razie" }));
  await user.click(screen.getByRole("button", { name: "Pomiń na razie" }));
  await user.click(nextButton());
  expect(save.mock.calls.map(([part]) => part)).toEqual([2]);

  await user.click(screen.getByRole("button", { name: "Usuń: Brakuje mi czasu" }));
  await user.click(screen.getByRole("button", { name: "Popraw: Mały warsztat" }));
  await user.clear(screen.getByLabelText("Popraw: Marzenie"));
  await user.type(screen.getByLabelText("Popraw: Marzenie"), "Duży warsztat{Enter}");
  await user.click(screen.getByRole("button", { name: "Popraw: Las" }));
  await user.type(screen.getByLabelText("Popraw: Ważne dla Ciebie"), " i góry{Escape}");
  expect(save).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: /^Zapisz i zacznij dzień/ }));
  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith(3, {
      habit: null,
      tone: "friend",
      about: { hard: ["Odkładam na później"], dream: "Duży warsztat", why: "Spokój", values: ["Spokój", "Niezależność", "Las"], time: "am", keep: ["Niedziele"] },
    }),
  );
});

test("a skipped question leaves nothing, also what was ticked in it", async () => {
  show(STEP.hard, { goals: ["sleep"] }, true);
  await user.click(screen.getByRole("checkbox", { name: "Brakuje mi czasu" }));
  await user.click(screen.getByRole("button", { name: "Pomiń na razie" }));
  await user.click(screen.getByRole("button", { name: "Wstecz" }));
  expect(screen.getByRole("checkbox", { name: "Brakuje mi czasu" })).not.toBeChecked();
});

test("a refresh past the saved steps starts again from the first one that is not saved", () => {
  window.history.replaceState(null, "", "/onboarding/9");
  render(<OnboardingWizard step={STEP.summary} reached={STEP.habit} asksAbout today="2026-12-16" nowMin={480} initialDraft={{ ...EMPTY, goals: ["sleep"] }} />);
  expect(screen.getByRole("heading", { name: "Wybierz jeden nawyk" })).toBeInTheDocument();
  expect(window.location.pathname).toBe("/onboarding/7");
});

test("a habit tied to a block that is gone is asked about again instead of being lost", async () => {
  show(STEP.tone, { goals: ["sleep"], habit: "Woda 2 l", when: "a" });
  await user.click(screen.getByRole("button", { name: /^Zacznij dzień/ }));
  expect(screen.getByRole("status")).toHaveTextContent("Wybierz, kiedy");
  expect(save).not.toHaveBeenCalled();
});

test("goals changed and left with Back in the browser are saved before the end", async () => {
  const wizardAt = <OnboardingWizard step={STEP.summary} reached={STEP.summary} asksAbout today="2026-12-16" nowMin={480} initialDraft={{ ...EMPTY, goals: ["sleep"] }} />;
  const { rerender } = render(wizardAt);
  await user.click(screen.getByRole("button", { name: "Zmień: Cele" }));
  await user.click(screen.getByRole("checkbox", { name: "Uczyć się i więcej czytać" }));
  address.path = "/onboarding/9";
  rerender(<OnboardingWizard {...wizardAt.props} />);
  expect(save).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /^Zapisz i zacznij dzień/ }));
  await waitFor(() => expect(save.mock.calls.map(([part]) => part)).toEqual([1, 3]));
  expect(save.mock.calls[0][1]).toMatchObject({ goals: ["sleep", "learn"] });
});

test("in the summary Enter after a removed line brings it back, and a held Enter saves nothing", async () => {
  show(STEP.summary, { goals: ["sleep"], about: { ...NO_ANSWERS, hard: ["Brakuje mi czasu"] } }, true);
  screen.getByRole("button", { name: "Usuń: Brakuje mi czasu" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Przywróć: Brakuje mi czasu" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Popraw: Brakuje mi czasu" })).toHaveFocus();
  fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
  expect(save).not.toHaveBeenCalled();
});

test("a reason without the dream is not lost in silence", async () => {
  show(STEP.dream, { goals: ["sleep"] }, true);
  await user.type(screen.getByLabelText(/^Co by Ci to dało/), "Spokój");
  await user.click(nextButton());
  expect(screen.getByRole("status")).toHaveTextContent("Wpisz też marzenie");
  await user.type(screen.getByLabelText("Marzenie"), "Mały warsztat");
  await user.click(nextButton());
  expect(screen.getByRole("heading", { name: "Na czym Ci najbardziej zależy?" })).toBeInTheDocument();
});
