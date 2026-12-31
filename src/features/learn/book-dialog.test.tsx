import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, toast, actions } = vi.hoisted(() => ({
  router: { refresh: vi.fn() },
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
  actions: {
    addBook: vi.fn(), updateBook: vi.fn(), patchBook: vi.fn(), finishBook: vi.fn(), undoBook: vi.fn(), deleteBook: vi.fn(),
    restoreBook: vi.fn(), setBookGoal: vi.fn(), saveGenre: vi.fn(), deleteGenre: vi.fn(), restoreGenre: vi.fn(),
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast }));
vi.mock("./book-actions", () => actions);

import { clearSaves } from "@/lib/saves";
import { BookDialog } from "./book-dialog";
import { BooksView } from "./books-view";
import { FillGenresDialog, GenresDialog } from "./genres-dialog";
import { useLearnSaves } from "./learn-saves";
import type { LearnData } from "./model";
import { makeBook, BOOKS, learnData } from "./test-data";

// The dialog over a screen, which shows the changes still being saved
type ScreenProps = { data: LearnData; children: (data: LearnData) => React.ReactNode };
const Screen = ({ data, children }: ScreenProps) => children(useLearnSaves(data));

beforeEach(() => {
  clearSaves();
  vi.clearAllMocks();
  for (const action of Object.values(actions)) action.mockResolvedValue({ ok: true });
});

const onClose = vi.fn();
const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const button = (name: string) => screen.getByRole("button", { name });
const clickUndo = () => act(async () => toast.mock.calls.at(-1)![1].action.onClick());

describe("\"Skończone!\"", () => {
  it("\"Skończyłem\" saves the rating and today's date, and \"Cofnij\" returns the page and the status", async () => {
    const user = userEvent.setup();
    const undo = { id: "b1", title: "Atomic Habits", status: "now", pages: 320, page: 142 };
    actions.finishBook.mockResolvedValue({ ok: true, undo });
    render(<BooksView data={learnData()} />);
    await user.click(within(within(screen.getByRole("region", { name: /Czytam teraz/ })).getByRole("article", { name: "Atomic Habits" })).getByRole("button", { name: "Skończyłem" }));
    await user.click(screen.getByRole("dialog").querySelector('[aria-label="4 z 5"]')!);
    await user.click(button("Zapisz jako przeczytaną"));
    expect(actions.finishBook).toHaveBeenCalledExactlyOnceWith("b1", { rating: 4, finishedOn: "2026-11-17", note: "" });
    expect(toast).toHaveBeenCalledWith("Przeczytana: „Atomic Habits” · wyzwanie 7 z 12", expect.anything());
    expect(screen.queryByRole("dialog")).toBeNull();

    await clickUndo();
    expect(actions.undoBook).toHaveBeenCalledExactlyOnceWith(undo);
    expect(within(screen.getByRole("region", { name: /Czytam teraz/ })).getByRole("article", { name: "Atomic Habits" })).toBeInTheDocument();
  });

  it("does not clear the rating and the note from the first reading", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "finish", book: makeBook({ rating: 5, note: "Super", status: "now" }) }} onClose={onClose} />);
    await user.click(button("Zapisz jako przeczytaną"));
    expect(actions.finishBook).toHaveBeenCalledWith("x", { rating: 5, finishedOn: "2026-11-17", note: "Super" });
  });

  it("a future day cannot be picked, and after a server error \"Ponów\" sends the same data", async () => {
    const user = userEvent.setup();
    actions.finishBook.mockResolvedValue({ ok: false, message: "Brak sieci" });
    render(<BookDialog data={learnData()} mode={{ kind: "finish", book: BOOKS[0] }} onClose={onClose} />);
    await user.click(button("Data: wt. 17.11"));
    const days = within(await screen.findByRole("dialog", { name: "Wybierz datę" }));
    expect(days.getByRole("button", { name: /18 listopada/ })).toBeDisabled();
    await user.click(days.getByRole("button", { name: /16 listopada/ }));
    await user.click(button("Zapisz jako przeczytaną"));
    expect(onClose).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Brak sieci", expect.anything());
    await act(async () => toast.error.mock.lastCall![1].action.onClick());
    expect(actions.finishBook.mock.calls).toEqual(Array(2).fill(["b1", { rating: 0, finishedOn: "2026-11-16", note: "" }]));
  });
});

describe("add and edit", () => {
  it("a genre form left open on the first step does not stop Escape on the second", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "add" }} onClose={onClose} />);
    await user.type(field("Tytuł"), "Dune");
    await user.click(button("+ Nowy"));
    await user.click(button("Dalej"));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("adding: the first step needs a title, the second pages and a finish date, and nothing is saved", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "add" }} onClose={onClose} />);
    await user.click(button("Dalej"));
    expect(screen.getAllByRole("alert").map((e) => e.textContent)).toEqual(["Podaj tytuł książki."]);
    expect(field("Tytuł")).toHaveFocus();
    await user.type(field("Tytuł"), "Projekt Hail Mary{Enter}");
    await user.click(screen.getByRole("radio", { name: "Przeczytane" }));
    await user.click(button("Dodaj"));
    expect(screen.getAllByRole("alert").map((e) => e.textContent)).toEqual(["Podaj liczbę stron, np. 320.", "Wybierz datę skończenia."]);
    expect(field("Liczba stron")).toHaveFocus();
    expect(actions.addBook).not.toHaveBeenCalled();
  });

  it("a page above the number of pages is an error", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "edit", book: BOOKS[0] }} onClose={onClose} />);
    await user.clear(field("Jestem na stronie"));
    await user.type(field("Jestem na stronie"), "321");
    await user.click(button("Zapisz zmiany"));
    expect(screen.getByRole("alert")).toHaveTextContent("Strona nie może być większa niż liczba stron.");
    expect(actions.updateBook).not.toHaveBeenCalled();
  });

  it("an imported book without pages and a date saves a genre change", async () => {
    const user = userEvent.setup();
    const book = makeBook({ title: "Stara", status: "read", pages: null, rating: 3, note: "Z tabeli" });
    render(<BookDialog data={learnData()} mode={{ kind: "edit", book }} onClose={onClose} />);
    await user.click(screen.getByRole("radio", { name: "Historia" }));
    await user.click(button("Zapisz zmiany"));
    expect(actions.updateBook).toHaveBeenCalledExactlyOnceWith("x", {
      title: "Stara", author: "Autor", status: "read", pages: null, page: 0, genreId: "Historia", rating: 3, finishedOn: null, note: "Z tabeli",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("editing an abandoned book keeps the page it stopped at", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "edit", book: BOOKS[11] }} onClose={onClose} />);
    await user.click(button("Zapisz zmiany"));
    expect(actions.updateBook).toHaveBeenCalledWith("b12", expect.objectContaining({ status: "drop", page: 88 }));
  });

  it("a new genre from the book dialog is selected at once and gets the first free color", async () => {
    const user = userEvent.setup();
    // Still being saved when the book is
    let resolve!: (result: object) => void;
    actions.saveGenre.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<Screen data={learnData()}>{(data) => <BookDialog data={data} mode={{ kind: "edit", book: BOOKS[10] }} onClose={onClose} />}</Screen>);
    await user.click(button("+ Nowy"));
    await user.type(field("Nowy gatunek"), "historia");
    await user.click(button("Dodaj"));
    expect(screen.getByRole("alert")).toHaveTextContent("Taki gatunek już jest.");
    await user.clear(field("Nowy gatunek"));
    await user.type(field("Nowy gatunek"), "Reportaż{Enter}");
    expect(actions.saveGenre).toHaveBeenCalledExactlyOnceWith({ id: null, name: "Reportaż", color: "#7a8f3c" }, expect.any(String));
    expect(screen.getByRole("radio", { name: "Reportaż" })).toBeChecked();
    await user.click(button("Zapisz zmiany"));
    expect(onClose).toHaveBeenCalled();
    expect(actions.updateBook).not.toHaveBeenCalled();
    await act(async () => resolve({ ok: true }));
    expect(actions.updateBook).toHaveBeenCalledWith("b11", expect.objectContaining({ genreId: actions.saveGenre.mock.calls[0][1] }));
  });

  it("Escape closes the genre form first, then the dialog", async () => {
    const user = userEvent.setup();
    render(<BookDialog data={learnData()} mode={{ kind: "add" }} onClose={onClose} />);
    await user.click(button("+ Nowy"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Nowy gatunek" })).toBeNull();
    expect(button("+ Nowy")).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("genres", () => {
  it("after closing the form the focus returns to the button that opened it", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<GenresDialog data={learnData()} onClose={onClose} />);
    for (const name of ["Edytuj gatunek: Historia", "Nowy gatunek"]) {
      await user.click(button(name));
      await user.keyboard("{Escape}");
      expect(button(name)).toHaveFocus();
      await user.click(button(name));
      await user.click(button("Anuluj"));
      expect(button(name)).toHaveFocus();
    }
    await user.click(button("Nowy gatunek"));
    await user.keyboard("Reportaż{Enter}");
    expect(button("Nowy gatunek")).toHaveFocus();
    await user.click(button("Edytuj gatunek: Historia"));
    await user.click(button("Edytuj gatunek: Finanse"));
    expect(field("Nazwa gatunku")).toHaveFocus();
    unmount();

    render(<BookDialog data={learnData()} mode={{ kind: "add" }} onClose={onClose} />);
    await user.click(button("+ Nowy"));
    await user.click(screen.getAllByRole("button", { name: "Anuluj" })[0]);
    expect(button("+ Nowy")).toHaveFocus();
    await user.click(button("+ Nowy"));
    await user.keyboard("Reportaż{Enter}");
    expect(button("+ Nowy")).toHaveFocus();
  });

  it("a deleted genre: the book has no genre, \"Cofnij\" returns it", async () => {
    const user = userEvent.setup();
    render(<BooksView data={learnData()} />);
    await user.click(screen.getByRole("button", { name: /^Gatunki/ }));
    await user.click(within(screen.getByRole("dialog", { name: "Gatunki" })).getByRole("button", { name: /Edytuj|Zarządzaj/ }));
    await user.dblClick(button("Usuń gatunek: Historia"));
    expect(actions.deleteGenre).toHaveBeenCalledExactlyOnceWith("Historia");
    expect(toast).toHaveBeenCalledExactlyOnceWith("Usunięto gatunek „Historia” · 1 książka bez gatunku", expect.anything());

    expect(screen.queryByRole("button", { name: "Usuń gatunek: Historia" })).toBeNull();

    await clickUndo();
    expect(actions.restoreGenre).toHaveBeenCalledExactlyOnceWith("Historia");
    expect(button("Usuń gatunek: Historia")).toBeInTheDocument();
  });

  it("renaming in a row, \"Cofnij\" saves the previous name", async () => {
    const user = userEvent.setup();
    const before = { id: "Historia", name: "Historia", color: "#a8a29e" };
    actions.saveGenre.mockResolvedValue({ ok: true, id: "Historia", before });
    render(<GenresDialog data={learnData()} onClose={onClose} />);
    await user.click(button("Edytuj gatunek: Historia"));
    await user.clear(field("Nazwa gatunku"));
    await user.type(field("Nazwa gatunku"), "Historia świata{Enter}");
    expect(actions.saveGenre).toHaveBeenLastCalledWith({ id: "Historia", name: "Historia świata", color: "#a8a29e" });
    expect(screen.queryByRole("textbox", { name: "Nazwa gatunku" })).toBeNull();
    await clickUndo();
    expect(actions.saveGenre).toHaveBeenLastCalledWith(before);
  });

  it("\"Uzupełnij\" saves at once, a filled book stays on the list, an error reverts the choice", async () => {
    const user = userEvent.setup();
    const fill = (data: LearnData) => <Screen data={data}>{(d) => <FillGenresDialog data={d} onClose={onClose} />}</Screen>;
    const { rerender } = render(fill(learnData()));
    const genre = (k: string, g: string) => within(screen.getByRole("radiogroup", { name: `Gatunek: ${k}` })).getByRole("radio", { name: g });
    expect(screen.getByRole("status")).toHaveTextContent("Zostało: 2 książki");
    await user.click(genre("Clean Code", "Programowanie"));
    expect(actions.patchBook).toHaveBeenCalledExactlyOnceWith("b11", { genreId: "Programowanie" });
    rerender(fill(learnData({ books: BOOKS.map((b) => (b.id === "b11" ? { ...b, genreId: "Programowanie" } : b)) })));
    expect(genre("Clean Code", "Programowanie")).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Zostało: 1 książka");

    actions.patchBook.mockResolvedValue({ ok: false, message: "Brak sieci" });
    await user.click(genre("Ostatnie życzenie", "Fantastyka"));
    expect(genre("Ostatnie życzenie", "Fantastyka")).not.toBeChecked();
    expect(toast.error).toHaveBeenCalledWith("Brak sieci", expect.anything());
  });
});
