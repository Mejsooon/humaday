import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, toast, actions, vault } = vi.hoisted(() => ({
  router: { refresh: vi.fn() },
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn(), getToasts: () => [] }),
  actions: { saveCategory: vi.fn(), deleteCategory: vi.fn() },
  vault: { status: "unlocked" },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./category-actions", () => actions);
vi.mock("@/features/vault/vault-provider", () => ({ useVault: () => ({ ...vault }) }));

import { CategoriesDialog } from "./categories-dialog";
import type { Entry, PasswordsData } from "./model";

const entry = (id: string, categoryId: string): Entry => ({
  id,
  version: "v",
  service: id,
  login: "l",
  url: "",
  categoryId,
  password: null,
  note: null,
  changed: "2026-10-02",
  tfa: false,
});
const data = (o: Partial<PasswordsData> = {}): PasswordsData => ({
  blockId: "b",
  fields: { service: "", login: "", password: "", url: "", category: "", note: "", changed: "", tfa: "" },
  categories: [
    { id: "praca", name: "Praca" },
    { id: "dom", name: "Prywatne" },
    { id: "puste", name: "Puste" },
  ],
  defaultCategoryId: "dom",
  entries: [entry("a", "praca"), entry("b", "praca"), entry("c", "dom")],
  lastAddedCategoryId: null,
  today: "2026-11-17",
  timezone: "Europe/Warsaw",
  ...o,
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const show = (o: Partial<PasswordsData> = {}) => render(<CategoriesDialog data={data(o)} onClose={vi.fn()} />);

beforeEach(() => {
  vi.resetAllMocks();
  vault.status = "unlocked";
  actions.saveCategory.mockResolvedValue({ ok: true, id: "nowa" });
  actions.deleteCategory.mockResolvedValue({ ok: true });
});

describe("categories", () => {
  it("an empty category disappears at once, without a question", async () => {
    const user = userEvent.setup();
    show();
    await user.click(button("Usuń kategorię: Puste"));
    expect(actions.deleteCategory).toHaveBeenCalledExactlyOnceWith("puste", null);
  });

  it("a category with passwords asks for a target (\"Prywatne\" by default) and sends the chosen one", async () => {
    const user = userEvent.setup();
    show({ categories: [...data().categories, { id: "bank", name: "Bankowość" }] });
    await user.click(button("Usuń kategorię: Praca"));
    const question = within(screen.getByRole("dialog", { name: "Usunąć „Praca”?" }));
    expect(question.getByText("Ma 2 hasła. Wybierz, dokąd je przenieść.")).toBeInTheDocument();
    expect(question.getByRole("radio", { name: "Prywatne" })).toBeChecked();
    await user.click(question.getByRole("button", { name: "Wróć" }));
    expect(actions.deleteCategory).not.toHaveBeenCalled();

    await user.click(button("Usuń kategorię: Praca"));
    await user.click(screen.getByRole("radio", { name: "Bankowość" }));
    await user.click(button("Przenieś i usuń"));
    expect(actions.deleteCategory).toHaveBeenCalledExactlyOnceWith("praca", "bank");
  });

  it("adding and renaming send the name once", async () => {
    const user = userEvent.setup();
    show();
    await user.click(button("Nowa kategoria"));
    await user.type(screen.getByRole("textbox", { name: "Nowa kategoria" }), "Bankowość{Enter}");
    expect(actions.saveCategory).toHaveBeenCalledExactlyOnceWith({ id: null, name: "Bankowość" });

    await user.click(button("Edytuj kategorię: Puste"));
    const name = screen.getByRole("textbox", { name: "Nazwa kategorii" });
    await user.clear(name);
    await user.type(name, "Pełne{Enter}");
    expect(actions.saveCategory).toHaveBeenLastCalledWith({ id: "puste", name: "Pełne" });
  });

  it("a failed removal: an error and fresh data", async () => {
    actions.deleteCategory.mockResolvedValue({ ok: false, message: "Ta kategoria ma hasła. Wybierz, dokąd je przenieść." });
    const user = userEvent.setup();
    show();
    await user.click(button("Usuń kategorię: Puste"));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("Ta kategoria ma hasła. Wybierz, dokąd je przenieść.");
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("a repeated name stays in the form, and the only category has no bin", async () => {
    const user = userEvent.setup();
    const { unmount } = show();
    await user.click(button("Edytuj kategorię: Puste"));
    await user.clear(screen.getByRole("textbox", { name: "Nazwa kategorii" }));
    await user.type(screen.getByRole("textbox", { name: "Nazwa kategorii" }), "PRACA{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Taka kategoria już jest.");
    expect(actions.saveCategory).not.toHaveBeenCalled();
    unmount();

    show({ categories: [{ id: "dom", name: "Prywatne" }] });
    expect(screen.queryByRole("button", { name: /^Usuń kategorię/ })).not.toBeInTheDocument();
  });
});
