import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { router, toast, actions, restoreRow, updateField, saveCalendarSettings } = vi.hoisted(() => ({
  router: { refresh: vi.fn() },
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
  actions: {
    setSubscriptionActive: vi.fn(),
    setSubscriptionRemind: vi.fn(),
    undoSubscription: vi.fn(),
    deleteSubscription: vi.fn(),
    setTodayRenewals: vi.fn(),
    addSubscription: vi.fn(),
    updateSubscription: vi.fn(),
  },
  restoreRow: vi.fn(),
  updateField: vi.fn(),
  saveCalendarSettings: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./subscription-actions", () => actions);
vi.mock("@/features/pages/actions", () => ({ restoreRow, updateField, importCsvRows: vi.fn() }));
vi.mock("@/features/calendar/settings-actions", () => ({ saveCalendarSettings }));

import { clearSaves } from "@/lib/saves";
import { SubsView } from "./subs-view";
import type { Subscription } from "./subscriptions";
import { moneyData } from "./test-data";

const undo = { rowId: "s1", at: "2026-11-17T12:00:00+00:00", values: { a: true }, remind: true, accountId: null };
beforeEach(() => {
  clearSaves();
  vi.resetAllMocks();
  for (const a of [...Object.values(actions), restoreRow, updateField, saveCalendarSettings]) a.mockResolvedValue({ ok: true });
  actions.setSubscriptionActive.mockResolvedValue({ ok: true, undo });
});

function openView(edit: (s: Subscription) => Subscription = (s) => s) {
  const { subs } = moneyData();
  render(<SubsView data={moneyData({ subs: { ...subs, subs: subs.subs.map(edit) } })} initialView="table" />);
  return userEvent.setup();
}
const list = () => screen.getByRole("region", { name: /Subskrypcje · 13/ });
const names = () =>
  within(list())
    .getAllByRole("button", { name: /^Akcje: / })
    .map((b) => b.getAttribute("aria-label")!.slice(7));
const text = () => list().textContent!.replace(/\s/g, " ");
const pickFromMenu = async (user: ReturnType<typeof userEvent.setup>, name: string, item: string) => {
  await user.click(screen.getByRole("button", { name: `Akcje: ${name}` }));
  await user.click(screen.getByRole("menuitem", { name: item }));
};
const clickUndo = () => act(() => (toast.mock.lastCall![1] as { action: { onClick: () => Promise<void> } }).action.onClick());

it("a renewal due today is among the upcoming ones, and once more in 30 days", async () => {
  openView((s) => (s.name === "Netflix" ? { ...s, anchor: "2026-11-17", next: "2026-11-17", days: 0 } : s));
  await userEvent.click(screen.getByRole("button", { name: /^Najbliższe/ }));
  const panel = screen.getByRole("dialog", { name: "Najbliższe" });
  const rows = within(panel).getAllByRole("listitem").map((item) => item.textContent!);
  expect([rows.length, rows.filter((r) => r.includes("Netflix")).length, rows.filter((r) => r.includes("dziś")).length]).toEqual([9, 2, 1]);
  expect(panel.textContent!.replace(/\s/g, " ")).toContain("razem 459,96");
});

it("the kind filter and the tab combine", async () => {
  const user = openView();
  await user.click(screen.getByRole("button", { name: "Rozrywka" }));
  expect(names()).toEqual(["Netflix", "YouTube Premium", "Spotify", "Disney+"]);
  await user.click(screen.getByRole("tab", { name: /^Wstrzymane/ }));
  expect(names()).toEqual(["Disney+"]);
  await user.click(screen.getByRole("tab", { name: /^W 7 dni/ }));
  await user.type(screen.getByRole("textbox", { name: "Szukaj subskrypcji" }), "you");
  expect(names()).toEqual(["YouTube Premium"]);
  // A checkbox of another kind: nothing matches both
  await user.click(within(list()).getAllByRole("button", { name: "Rodzaj" })[0]);
  await user.click(screen.getByRole("checkbox", { name: /Praca/ }));
  await user.click(screen.getByRole("button", { name: "Gotowe" }));
  expect(list()).toHaveTextContent("Nic nie pasuje");
  await user.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
  expect(names()).toHaveLength(13);
});

it("sorting by price, without a price last", async () => {
  const user = openView((s) => (s.name === "Spotify" ? { ...s, price: null } : s.name === "Netflix" ? { ...s, next: null, days: null } : s));
  // By date by default: without a date last
  expect(names().at(-1)).toBe("Netflix");
  const price = screen.getByRole("button", { name: /^Cena/ });
  await user.click(price);
  expect([names()[0], names().at(-1)]).toEqual(["iCloud+", "Spotify"]);
  await user.click(price);
  expect([names()[0], names().at(-1)]).toEqual(["Framer Mini", "Spotify"]);
});

it("one cloud: the insight button is disabled and says why", async () => {
  openView((s) => (s.name === "iCloud+" ? { ...s, active: false } : s));
  expect(screen.getByRole("button", { name: "Wniosek" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Wniosek" })).toHaveAttribute("title", "Pojawi się, gdy będziesz mieć co najmniej dwie aktywne chmury z ceną");
});

it("the insight pauses the cheaper cloud and can be undone", async () => {
  // A yearly one is converted to a month: 240 PLN a year is less than 46.99 PLN a month
  const user = openView((s) => (s.name === "iCloud+" ? { ...s, price: 24000, cycle: "year" } : s));
  const insight = async () => {
    await user.click(screen.getByRole("button", { name: "Wniosek" }));
    return screen.getByRole("dialog", { name: "Wniosek" });
  };
  expect((await insight()).textContent!.replace(/\s/g, " ")).toContain(
    "Dwie chmury kosztują razem 66,99 zł miesięcznie. Google One 2 TB pewnie wystarczy, iCloud+ możesz wstrzymać przed odnowieniem 15.12.",
  );
  await user.click(screen.getByRole("button", { name: "Pokaż w tabeli" }));
  // The block closes, so focus goes back to its button
  expect(screen.queryByRole("dialog", { name: "Wniosek" })).toBeNull();
  expect(screen.getByRole("button", { name: "Wniosek" })).toHaveFocus();
  expect(names()).toEqual(["Google One 2 TB", "iCloud+"]);
  await user.click(within(await insight()).getByRole("button", { name: "Wstrzymaj iCloud+" }));
  expect(actions.setSubscriptionActive).toHaveBeenCalledWith("s3", false);
  await clickUndo();
  expect(actions.undoSubscription).toHaveBeenCalledWith(undo);
});

it("the footer sum counts only the active ones shown", async () => {
  const user = openView();
  expect(text()).toContain("13 z 13 · suma pokazanych 517,79 zł / mies.");
  await user.click(screen.getByRole("button", { name: "Rozrywka" }));
  expect(text()).toContain("4 z 13 · rodzaj Rozrywka · suma pokazanych 96,98 zł / mies.");
});

it("\"Wstrzymaj\" in the delete dialog does not delete", async () => {
  const user = openView();
  await pickFromMenu(user, "Netflix", "Usuń");
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Wstrzymaj" }));
  expect(actions.setSubscriptionActive).toHaveBeenCalledWith("s1", false);
  expect(actions.deleteSubscription).not.toHaveBeenCalled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("\"Usuń\" closes the dialog and takes the row away at once, an error brings it back, and \"Cofnij\" restores it", async () => {
  let answer: (result: null) => void = () => {};
  actions.deleteSubscription.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const user = openView();
  await pickFromMenu(user, "Netflix", "Usuń");
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Usuń" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  const menuButton = { name: "Akcje: Netflix" };
  expect(screen.queryByRole("button", menuButton)).toBeNull();
  await act(async () => answer(null));
  expect(screen.getByRole("button", menuButton)).toBeInTheDocument();
  await act(async () => toast.error.mock.lastCall![1].action.onClick());
  expect(actions.deleteSubscription.mock.calls).toEqual([["s1"], ["s1"]]);
  expect(screen.queryByRole("button", menuButton)).toBeNull();
  await clickUndo();
  expect(restoreRow).toHaveBeenCalledWith("s1");
  expect(screen.getByRole("button", menuButton)).toBeInTheDocument();
});

it("an edit shows before the answer, and changes waiting in the queue add up", async () => {
  actions.updateSubscription.mockReturnValue(new Promise(() => {}));
  const user = openView();
  await pickFromMenu(user, "Netflix", "Edytuj");
  await user.clear(screen.getByLabelText("Cena"));
  await user.type(screen.getByLabelText("Cena"), "50");
  await user.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await pickFromMenu(user, "Netflix", "Wstrzymaj");
  expect(actions.setSubscriptionActive).not.toHaveBeenCalled();
  await user.click(screen.getByRole("tab", { name: /^Wstrzymane/ }));
  expect(names()).toEqual(["Netflix", "Disney+"]);
  expect(text()).toContain("50,00");
});

it("without a state to undo the toast has no \"Cofnij\"", async () => {
  actions.setSubscriptionRemind.mockResolvedValue({ ok: true });
  const user = openView();
  await pickFromMenu(user, "Netflix", "Nie pokazuj w kalendarzu");
  expect(actions.setSubscriptionRemind).toHaveBeenCalledWith("s1", false);
  expect(toast).toHaveBeenCalledWith("„Netflix”: usunięto z kalendarza", { id: undefined, action: undefined });
});

it("the calendar switch changes at once, and an error reverts it", async () => {
  let respond: (result: object) => void = () => {};
  saveCalendarSettings.mockReturnValue(new Promise((r) => (respond = r)));
  const user = openView();
  await user.click(screen.getByRole("button", { name: "Kalendarz" }));
  const toggle = screen.getByRole("switch", { name: "Odnowienia w kalendarzu" });
  await user.click(toggle);
  expect(toggle).not.toBeChecked();
  expect(saveCalendarSettings).toHaveBeenCalledWith({ showRenewals: false });
  expect(updateField).not.toHaveBeenCalled();
  await act(async () => respond({ ok: false, message: "Błąd" }));
  await waitFor(() => expect(toggle).toBeChecked());
  expect(toast.error).toHaveBeenCalledWith("Błąd", expect.anything());
});

it("switching on renewals in the calendar also switches on the field hidden by the old menu", async () => {
  const { subs } = moneyData();
  const fields = subs.fields.map((f) => (f.type === "renewal" ? { ...f, config: { ...f.config, show_in_calendar: false } } : f));
  render(<SubsView data={moneyData({ showRenewals: false, subs: { ...subs, fields } })} initialView="table" />);
  await userEvent.click(screen.getByRole("button", { name: "Kalendarz" }));
  const toggle = screen.getByRole("switch", { name: "Odnowienia w kalendarzu" });
  updateField.mockResolvedValueOnce({ ok: false, message: "Błąd pola" });
  await userEvent.click(toggle);
  expect(toast.error).toHaveBeenCalledWith("Błąd pola", expect.anything());
  expect(saveCalendarSettings).not.toHaveBeenCalled();
  await waitFor(() => expect(toggle).not.toBeChecked());

  await userEvent.click(toggle);
  expect(updateField).toHaveBeenLastCalledWith("r", { config: { system: true, cycle_field_id: "p", active_field_id: "a", show_in_calendar: true } });
  expect(saveCalendarSettings).toHaveBeenCalledWith({ showRenewals: true });
});

it("\"Edytuj\" opens the dialog with that subscription, and an added one returns to the \"Wszystkie\" tab", async () => {
  actions.addSubscription.mockResolvedValue({ ok: true, id: "new" });
  const user = openView();
  await pickFromMenu(user, "Spotify", "Edytuj");
  expect(screen.getByLabelText("Nazwa")).toHaveValue("Spotify");
  await user.click(screen.getByRole("button", { name: "Anuluj" }));
  await user.click(screen.getByRole("tab", { name: /^Wstrzymane/ }));
  await user.click(screen.getByRole("button", { name: "Dodaj subskrypcję" }));
  await user.type(screen.getByLabelText("Nazwa"), "HBO");
  await user.type(screen.getByLabelText("Cena"), "30{Enter}");
  await user.click(screen.getByRole("button", { name: "Dalej" }));
  await user.click(screen.getByRole("button", { name: "Dodaj" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(names()).toHaveLength(13);
});
