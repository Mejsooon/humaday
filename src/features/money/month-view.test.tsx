import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { toast, actions, trash } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
  actions: { addExpense: vi.fn(), updateExpense: vi.fn(), discardExpense: vi.fn(), saveCategory: vi.fn(), undoCategory: vi.fn(), deleteCategory: vi.fn(), restoreCategory: vi.fn() },
  trash: { trashTransaction: vi.fn(), restoreTransaction: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./expense-actions", () => actions);
vi.mock("@/features/settings/trash-actions", () => trash);

import { clearSaves } from "@/lib/saves";
import { MonthView } from "./month-view";
import { monthData, octoberData } from "./test-data";

beforeEach(() => {
  clearSaves();
  vi.clearAllMocks();
  for (const a of [...Object.values(actions), ...Object.values(trash)]) a.mockResolvedValue({ ok: true, id: "new" });
});
const clickUndo = () => act(() => (toast.mock.lastCall![1] as { action: { onClick: () => Promise<void> } }).action.onClick());
const message = () => String(toast.mock.lastCall![0]).replace(/\s/g, " ");
const open = (data = monthData()) => {
  const view = render(<MonthView data={data} />);
  return { user: userEvent.setup(), ...view };
};
const rows = () => within(screen.getByRole("table")).getAllByRole("button", { name: /^Akcje: / }).map((b) => b.getAttribute("aria-label")!.slice(7));
const menuOf = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole("button", { name: `Akcje: ${name}` }));
  return screen.getAllByRole("menuitem").map((i) => i.textContent);
};
const dialog = () => within(screen.getByRole("dialog"));

it("moves between months and stops at both ends", () => {
  const { rerender } = open();
  expect(screen.getByRole("link", { name: "Poprzedni miesiąc: październik" })).toHaveAttribute("href", "/wydatki?miesiac=2026-10");
  expect(screen.getByRole("button", { name: "To bieżący miesiąc" })).toBeDisabled();
  rerender(<MonthView data={octoberData()} />);
  expect(screen.getByRole("link", { name: "Następny miesiąc: listopad" })).toHaveAttribute("href", "/wydatki");
  expect(screen.getByRole("button", { name: "To pierwszy miesiąc z wydatkami" })).toBeDisabled();
});

it("a category filters the list, and another month clears the filter", async () => {
  const { user, rerender } = open();
  await user.click(screen.getByRole("button", { name: /^Transport\s?\d/ }));
  expect(rows()).toEqual(["Bilet miesięczny MPK", "Orlen"]);
  rerender(<MonthView data={octoberData()} />);
  expect(rows()).toHaveLength(12);
  await user.click(screen.getByRole("button", { name: /^Pokaż wszystkie/ }));
  await user.type(screen.getByRole("textbox", { name: "Szukaj wydatku" }), "zabka");
  expect(rows()).toEqual(["Żabka"]);
});

it("each kind of expense has its own menu: renewals and trips lead to their screens", async () => {
  const { user } = open();
  expect(await menuOf(user, "Orlen").catch(() => null)).toEqual(null);
  await user.click(screen.getByRole("button", { name: /^Pokaż wszystkie/ }));
  expect(await menuOf(user, "Orlen")).toEqual(["Edytuj", "Duplikuj na dziś", "Usuń"]);
  await user.keyboard("{Escape}");
  expect(await menuOf(user, "Karta SIM")).toEqual(["Otwórz wyjazd"]);
  await user.keyboard("{Escape}");
  expect(await menuOf(user, "Spotify")).toEqual(["Otwórz w Subskrypcjach", "Usuń"]);
});

it("adds an expense to the filtered category, and undo takes it back", async () => {
  const { user } = open();
  await user.click(screen.getByRole("button", { name: /^Rozrywka\s?\d/ }));
  await user.click(screen.getByRole("button", { name: "Dodaj wydatek" }));
  await user.click(dialog().getByRole("button", { name: "Dodaj wydatek" }));
  expect(dialog().getAllByRole("alert")).toHaveLength(2);
  expect(actions.addExpense).not.toHaveBeenCalled();
  await user.type(dialog().getByRole("textbox", { name: /Kwota/ }), "24,50");
  await user.click(dialog().getByRole("radio", { name: "Wczoraj" }));
  await user.type(dialog().getByRole("textbox", { name: /Na co/ }), "Bilard{Enter}");
  expect(actions.addExpense).toHaveBeenCalledWith({ amount: 2450, date: "2026-11-16", description: "Bilard", categoryId: "fun" }, expect.any(String));
  await waitFor(() => expect(message()).toBe("Wydatek 24,50 zł · Bilard"));
  await clickUndo();
  expect(actions.discardExpense).toHaveBeenCalledWith(actions.addExpense.mock.calls[0][1]);
  expect(rows()).not.toContain("Bilard");
});

it("in a past month the date starts at its last day, and nobody picks the two self-filled categories", async () => {
  const { user } = open(octoberData());
  await user.click(screen.getByRole("button", { name: "Dodaj wydatek" }));
  const categories = within(dialog().getByRole("radiogroup", { name: "Kategoria" }));
  expect(categories.queryByRole("radio", { name: /Subskrypcje|Podróże/ })).toBeNull();
  await user.type(dialog().getByRole("textbox", { name: /Kwota/ }), "5");
  await user.type(dialog().getByRole("textbox", { name: /Na co/ }), "Kawa{Enter}");
  expect(actions.addExpense).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-10-31", categoryId: "food" }), expect.any(String));
});

it("a category added on the way is chosen at once", async () => {
  actions.saveCategory.mockResolvedValue({ ok: true, id: "pets", undo: { id: "pets" } });
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "Dodaj wydatek" }));
  await user.type(dialog().getByRole("textbox", { name: /Kwota/ }), "120");
  await user.type(dialog().getByRole("textbox", { name: /Na co/ }), "Karma");
  await user.click(dialog().getByRole("button", { name: "+ Nowa" }));
  await user.type(screen.getByRole("textbox", { name: "Nazwa" }), "Zwierzęta{Enter}");
  await waitFor(() => expect(screen.getByRole("radio", { name: "Zwierzęta" })).toHaveAttribute("aria-checked", "true"));
  await user.click(dialog().getByRole("button", { name: "Dodaj wydatek" }));
  expect(actions.addExpense).toHaveBeenCalledWith(expect.objectContaining({ description: "Karma", categoryId: "pets" }), expect.any(String));
});

it("an edit and a deletion can be undone", async () => {
  const before = { amount: 3800, date: "2026-11-16", description: "Kino, Diuna", categoryId: "fun" };
  actions.updateExpense.mockResolvedValue({ ok: true, before });
  const { user } = open();
  await menuOf(user, "Kino, Diuna");
  await user.click(screen.getByRole("menuitem", { name: "Edytuj" }));
  const amount = dialog().getByRole("textbox", { name: /Kwota/ });
  await user.clear(amount);
  await user.type(amount, "40{Enter}");
  expect(actions.updateExpense).toHaveBeenLastCalledWith("2026-11-1", { ...before, amount: 4000 });
  await waitFor(() => expect(toast).toHaveBeenCalled());
  await clickUndo();
  expect(actions.updateExpense).toHaveBeenLastCalledWith("2026-11-1", before, true);

  await menuOf(user, "Kino, Diuna");
  await user.click(screen.getByRole("menuitem", { name: "Usuń" }));
  await waitFor(() => expect(message()).toBe("„Kino, Diuna” (38,00 zł) w Koszu"));
  await clickUndo();
  expect(trash.restoreTransaction).toHaveBeenCalledWith("2026-11-1");
});

it("deleting a used category asks where its expenses go, and a built-in one cannot be deleted", async () => {
  actions.deleteCategory.mockResolvedValue({ ok: true, moved: ["a", "b"] });
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "Edytuj kategorię: Podróże" }));
  expect(dialog().queryByRole("button", { name: "Usuń" })).toBeNull();
  expect(dialog().getByRole("textbox", { name: "Nazwa" })).toBeDisabled();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Edytuj kategorię: Studia" }));
  await user.click(dialog().getByRole("button", { name: "Usuń" }));
  expect(actions.deleteCategory).not.toHaveBeenCalled();
  await user.click(dialog().getByRole("button", { name: "Przenieś i usuń" }));
  expect(actions.deleteCategory).toHaveBeenCalledWith("study", "other");
  await waitFor(() => expect(message()).toBe("Usunięto „Studia” · 2 wydatki w „Inne”"));
  await clickUndo();
  expect(actions.restoreCategory).toHaveBeenCalledWith("study", ["a", "b"], "other");
});

it("a new expense shows before it is saved; after an error it goes away and repeating sends the same id", async () => {
  let answer!: (result: { ok: boolean; message?: string }) => void;
  actions.addExpense.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "Dodaj wydatek" }));
  await user.type(dialog().getByRole("textbox", { name: /Kwota/ }), "5");
  await user.type(dialog().getByRole("textbox", { name: /Na co/ }), "Kawa na wynos{Enter}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(rows()[0]).toBe("Kawa na wynos");
  await act(async () => answer({ ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." }));
  expect(rows()).not.toContain("Kawa na wynos");
  await act(async () => (toast.error.mock.lastCall![1] as { action: { onClick: () => void } }).action.onClick());
  expect(rows()[0]).toBe("Kawa na wynos");
  expect(actions.addExpense.mock.calls[1]).toEqual(actions.addExpense.mock.calls[0]);
});
