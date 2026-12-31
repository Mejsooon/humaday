// Saves of expenses and categories: the change shows at once and the save runs in the background
import { restoreTransaction, trashTransaction } from "@/features/settings/trash-actions";
import { save, savedToast, useSaves } from "@/lib/saves";
import { addExpense, deleteCategory, discardExpense, restoreCategory, saveCategory, undoCategory, updateExpense, type ExpenseInput } from "./expense-actions";
import { changeExpense, moveExpenses, type Category, type Expense, type MonthData } from "./model";

const SCOPE = "money";
type Change = (d: MonthData) => MonthData;

export const useMoneySaves = (server: MonthData) => useSaves(SCOPE, server, server);

// Returns the id, known before the save
export function saveNewExpense(input: ExpenseInput, text: string): string {
  const expense: Expense = { id: crypto.randomUUID(), ...input, source: "own", trip: null };
  const { id } = expense;
  void save({
    scope: SCOPE,
    key: id,
    creates: true,
    change: (d: MonthData) => changeExpense(d, null, expense),
    send: () => addExpense(input, id),
    onSaved: () => savedToast(text, () => save({ scope: SCOPE, key: id, change: (d: MonthData) => changeExpense(d, expense, null), send: () => discardExpense(id) })),
  });
  return id;
}

export function saveExpense(before: Expense, input: ExpenseInput, text: string) {
  const { id } = before;
  const after = { ...before, ...input };
  void save({
    scope: SCOPE,
    key: id,
    change: (d: MonthData) => changeExpense(d, before, after),
    send: () => updateExpense(id, input),
    onSaved: ({ before: stored }) =>
      savedToast(text, stored && (() => save({ scope: SCOPE, key: id, change: (d: MonthData) => changeExpense(d, after, { ...before, ...stored }), send: () => updateExpense(id, stored, true) }))),
  });
}

export function deleteExpense(expense: Expense, text: string) {
  const { id } = expense;
  void save({
    scope: SCOPE,
    key: id,
    change: (d: MonthData) => changeExpense(d, expense, null),
    send: () => trashTransaction(id),
    onSaved: () => savedToast(text, () => save({ scope: SCOPE, key: id, change: (d: MonthData) => changeExpense(d, null, expense), send: () => restoreTransaction(id) })),
  });
}

const changeCategory = (c: Category): Change => (d) => ({ ...d, categories: d.categories.map((x) => (x.id === c.id ? { ...x, ...c } : x)) });

export function saveCategoryChange(before: Category, after: Category, text: string) {
  const { id } = before;
  void save({
    scope: SCOPE,
    key: id,
    change: changeCategory(after),
    send: () => saveCategory({ id, name: after.name, color: after.color }),
    onSaved: ({ undo }) => savedToast(text, undo === undefined ? undefined : () => save({ scope: SCOPE, key: id, change: changeCategory(before), send: () => undoCategory(undo) })),
  });
}

export function removeCategory(category: Category, toId: string, text: string) {
  const { id } = category;
  void save({
    scope: SCOPE,
    key: id,
    change: (d: MonthData) => ({ ...moveExpenses(d, id, toId), categories: d.categories.filter((c) => c.id !== id) }),
    send: () => deleteCategory(id, toId),
    onSaved: ({ moved }) =>
      savedToast(
        text,
        moved &&
          (() =>
            save({
              scope: SCOPE,
              key: id,
              // Before "Inne", where a new one also goes
              change: (d: MonthData) =>
                d.categories.some((c) => c.id === id) ? d : { ...moveExpenses(d, toId, id, moved), categories: d.categories.flatMap((c) => (c.system === "other" ? [category, c] : [c])) },
              send: () => restoreCategory(id, moved, toId),
            })),
      ),
  });
}
