// Saves of expenses and categories: the change shows at once and the save runs in the background
import { toast } from "sonner";

import { trashTransaction } from "@/features/settings/trash-actions";
import { save, useSaves } from "@/lib/saves";
import { addExpense, deleteCategory, saveCategory, updateExpense, type ExpenseInput } from "./expense-actions";
import { changeExpense, moveExpenses, type Category, type Expense, type MonthData } from "./model";

const SCOPE = "money";
export const useMoneySaves = (server: MonthData) => useSaves(SCOPE, server, server);

// Returns the id, known before the save. `text` is for an expense that the open month does not show.
export function saveNewExpense(input: ExpenseInput, text?: string): string {
  const expense: Expense = { id: crypto.randomUUID(), ...input, source: "own", trip: null };
  const { id } = expense;
  void save({
    scope: SCOPE,
    key: id,
    creates: true,
    change: (d: MonthData) => changeExpense(d, null, expense),
    send: () => addExpense(input, id),
    onSaved: () => text && toast(text),
  });
  return id;
}

export function saveExpense(before: Expense, input: ExpenseInput, text?: string) {
  void save({
    scope: SCOPE,
    key: before.id,
    change: (d: MonthData) => changeExpense(d, before, { ...before, ...input }),
    send: () => updateExpense(before.id, input),
    onSaved: () => text && toast(text),
  });
}

export function deleteExpense(expense: Expense) {
  const { id } = expense;
  void save({ scope: SCOPE, key: id, deletes: true, change: (d: MonthData) => changeExpense(d, expense, null), send: () => trashTransaction(id) });
}

export function saveCategoryChange({ id, name, color }: Category) {
  void save({
    scope: SCOPE,
    key: id,
    change: (d: MonthData) => ({ ...d, categories: d.categories.map((c) => (c.id === id ? { ...c, name, color } : c)) }),
    send: () => saveCategory({ id, name, color }),
  });
}

export function removeCategory(id: string, toId: string) {
  void save({
    scope: SCOPE,
    key: id,
    deletes: true,
    change: (d: MonthData) => ({ ...moveExpenses(d, id, toId), categories: d.categories.filter((c) => c.id !== id) }),
    send: () => deleteCategory(id, toId),
  });
}
