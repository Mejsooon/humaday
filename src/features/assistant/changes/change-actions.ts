"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { idSchema } from "@/features/calendar/schemas";
import { loadTripProfile } from "@/features/travel/load-travel";
import { createClient } from "@/lib/supabase/server";
import { loadAccess, type Access } from "../access";
import { mayAct } from "../app-actions";
import { followHabitChange, followHabitChoice, prepareHabitChoice } from "../returns/review-card";
import { advance, fillOf, isUndoable, loadAppChanges, loadRecentRows, loadRow, planOf, toView, type ChangeRow, type ChangeState, type ChangeView, type Db, type StoredOp } from "./change-store";
import type { FilledRow } from "./fill";
import { NO_PICKS, type MenuPicks } from "./menu";
import { moduleOf, type OpKind } from "./operations";
import { fromPlan } from "./plan";
import { refusal, runApply, runChoice, runFill, runMenu, runPlan, runUndo, settle, type Outcome } from "./execute";

// change: the card as it is now, so that the screen need not reload it; null = there is no such change.
// conflict: what was changed later; undoChange with force undoes it anyway. made: of chooseChange, the change it made.
export type ChangeResult = { ok: true; change: ChangeView; made?: ChangeView } | { ok: false; message: string; conflict?: string; change: ChangeView | null };

const SAVE_ERROR = "Nie udało się zapisać. Spróbuj ponownie.";
const NO_CHANGE = "Nie znaleziono tej zmiany.";
const PROGRESS = "Ta zmiana właśnie się zapisuje. Poczekaj chwilę.";

const NEEDS_HEALTH = "Do tego potrzebna jest zgoda na dane o zdrowiu. Włączysz ją w Ustawieniach, w zakładce Konto. Nic się nie zmieniło.";
const isNight = (op: StoredOp) => op.kind === "log_sleep" || (op.kind === "app" && !mayAct(op.action, []));
const isHealth = (op: StoredOp) => isNight(op) || ["sport", "food"].includes(moduleOf(op));

type Ready = { supabase: Db; userId: string; access: Access; row: ChangeRow };
const refused = (message: string, row: ChangeRow | null = null): ChangeResult => ({ ok: false, message, change: row && toView(row) });
const toResult = ({ ok, row, message, conflict }: Outcome): ChangeResult =>
  ok ? { ok: true, change: toView(row) } : { ok: false, message: message ?? SAVE_ERROR, ...(conflict !== undefined && { conflict }), change: toView(row) };

async function session(): Promise<{ supabase: Db; userId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");
  return { supabase, userId: user.id };
}

// from: the states the action works from. done: the state it leads to; being there already is a success, because a
// second click and a second window want the same.
async function withRow(id: string, from: ChangeState[], done: ChangeState, run: (ready: Ready) => Promise<ChangeResult>): Promise<ChangeResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return refused(NO_CHANGE);
  try {
    const stored = await loadRow(supabase, userId, id);
    if (!stored) return refused(NO_CHANGE);
    // A change of a connected app does not need the assistant
    const access = await loadAccess(supabase, userId, Boolean(stored.connection_id));
    if (!access.enabled) return refused(NO_CHANGE);
    const row = await settled(supabase, userId, stored);
    if (row.state === done) return { ok: true, change: toView(row) };
    if (row.state === "applying" || row.state === "undoing") return refused(PROGRESS, row);
    if (!from.includes(row.state)) return refused("Ta karta wygląda już inaczej.", row);
    return await run({ supabase, userId, access, row });
  } catch (error) {
    console.error("Assistant change action", (error as { code?: string } | null)?.code ?? (error as Error)?.name);
    return refused(SAVE_ERROR);
  }
}

// Finishes what a killed function left behind, with the day of the next question about a habit that was put off
async function settled(supabase: Db, userId: string, stored: ChangeRow): Promise<ChangeRow> {
  const clock = stored.kind === "choice" && stored.state === "applying" && stored.card.review ? await loadTripProfile(supabase, userId) : null;
  const row = await settle(supabase, userId, stored);
  if (clock && row.state === "applied" && typeof row.card.chosen === "number") await followHabitChoice(supabase, userId, row, row.card.chosen, clock.today);
  return row;
}

async function apply({ supabase, userId, access, row }: Ready): Promise<ChangeResult> {
  if (row.kind === "choice") return refused("Wybierz jedną z odpowiedzi.", row);
  if (fillOf(row)) return refused("Najpierw wybierz, co zapisać.", row);
  const ops = row.ops as StoredOp[];
  if (ops.some(isNight) && !access.sources.includes("sleep")) return refused(NEEDS_HEALTH, row);
  const message = await refusal(supabase, userId, access, ops, Boolean(row.connection_id));
  if (message) return refused(message, row);
  return toResult(await runApply(supabase, userId, row, access.sources));
}

// "Zastosuj", also after "Nie teraz"
export async function applyChange(id: string): Promise<ChangeResult> {
  return withRow(id, ["open", "declined"], "applied", apply);
}

// "Zapisz (N)" of the card "Uzupełnij". values: [{ row, value }], only the rows that the person filled in
export async function applyFill(id: string, values: FilledRow[]): Promise<ChangeResult> {
  return withRow(id, ["open", "declined", "failed"], "applied", async ({ supabase, userId, access, row }) => {
    const form = fillOf(row);
    if (!form) return refused("Ta karta wygląda już inaczej.", row);
    const message = await refusal(supabase, userId, access, form.ops);
    return message ? refused(message, row) : toResult(await runFill(supabase, userId, row, values, access.sources));
  });
}

// ops: what the card would do, for the permission; null = it is not such a card
function applyPicked(id: string, picks: MenuPicks, ops: (row: ChangeRow) => readonly OpKind[] | null, run: typeof runMenu): Promise<ChangeResult> {
  return withRow(id, ["open", "declined", "failed", "undone"], "applied", async ({ supabase, userId, access, row }) => {
    const kinds = ops(row);
    const message = kinds ? await refusal(supabase, userId, access, kinds) : "Ta karta wygląda już inaczej.";
    return message ? refused(message, row) : toResult(await run(supabase, userId, row, picks, access.sources));
  });
}

// "Dodaj wybrane (N)" of a meal plan, also again after undoing
export async function applyMenu(id: string, picks: MenuPicks): Promise<ChangeResult> {
  return applyPicked(id, picks, () => [{ kind: "add_meals" }], runMenu);
}

// "Dodaj wybrane (N)" of a week or of a training
export async function applyPlan(id: string, picks: MenuPicks): Promise<ChangeResult> {
  return applyPicked(id, picks, (row) => {
    const form = planOf(row);
    return form && fromPlan(form, NO_PICKS).ops;
  }, runPlan);
}

// "Przywróć zmianę"
export async function redoChange(id: string): Promise<ChangeResult> {
  return withRow(id, ["undone"], "applied", async (ready) => {
    const result = await apply(ready);
    if (result.ok) await followHabitChange(ready.supabase, ready.userId, ready.row, true);
    return result;
  });
}

// "Nie teraz"
export async function declineChange(id: string): Promise<ChangeResult> {
  return withRow(id, ["open"], "declined", async ({ supabase, userId, row }) => {
    const declined = await advance(supabase, userId, row, { state: "declined", card: { ...row.card, note: null } });
    return declined ? { ok: true, change: toView(declined) } : refused(PROGRESS, row);
  });
}

// A button of a choice card
export async function chooseChange(id: string, optionIndex: number): Promise<ChangeResult> {
  return withRow(id, ["open", "declined"], "applied", async ({ supabase, userId, access, row }) => {
    if (row.kind !== "choice" || !z.number().int().min(0).max(9).safeParse(optionIndex).success) return refused("Nie ma takiej odpowiedzi.", row);
    const ops = (row.ops as StoredOp[][])[optionIndex] ?? [];
    const message = ops.length > 0 ? await refusal(supabase, userId, access, ops) : null;
    if (message) return refused(message, row);
    const clock = row.card.review ? await loadTripProfile(supabase, userId) : null;
    const ready = clock ? await prepareHabitChoice(supabase, userId, row, optionIndex, access, clock) : row;
    if (!ready) return refused("Ten nawyk wygląda już inaczej niż na karcie. Nic się nie zmieniło.", row);
    const { outcome, child } = await runChoice(supabase, userId, ready, optionIndex, access.sources);
    if (outcome.ok && clock) await followHabitChoice(supabase, userId, row, optionIndex, clock.today);
    const result = toResult(outcome);
    return result.ok && child ? { ...result, made: toView(child) } : result;
  });
}

// Also without a consent: whoever withdraws it must still be able to take the changes back
export async function undoChange(id: string, options: { force?: boolean } = {}): Promise<ChangeResult> {
  return withRow(id, ["applied", "failed"], "undone", async ({ supabase, userId, access, row }) => {
    if (!isUndoable(row)) return refused("Tu nie ma czego cofać.", row);
    // The database hides health data then, so an added workout or night would look as if it were already gone
    if ((row.ops as StoredOp[]).some(isHealth)) {
      const { sources } = row.connection_id ? access : await loadAccess(supabase, userId, true);
      if (!sources.includes("sleep")) return refused(NEEDS_HEALTH, row);
    }
    const outcome = await runUndo(supabase, userId, row, options?.force === true);
    if (outcome.ok) await followHabitChange(supabase, userId, row, false);
    return toResult(outcome);
  });
}

// For a card that shows "applying" or "undoing": finishes what a killed function left behind, at the earliest after six
// minutes
export async function refreshChange(id: string): Promise<ChangeResult> {
  const { supabase, userId } = await session();
  if (!idSchema.safeParse(id).success) return refused(NO_CHANGE);
  try {
    const row = await loadRow(supabase, userId, id);
    return row ? { ok: true, change: toView(await settled(supabase, userId, row)) } : refused(NO_CHANGE);
  } catch (error) {
    console.error("Assistant change refresh", (error as { code?: string } | null)?.code ?? (error as Error)?.name);
    return refused(SAVE_ERROR);
  }
}

// "Ostatnie zmiany" in Settings, 30 days, also without a consent: of the assistant or of the connected apps
export async function listChanges(by: "assistant" | "apps" = "assistant"): Promise<{ ok: true; changes: ChangeView[] } | { ok: false; message: string }> {
  const { supabase, userId } = await session();
  try {
    return { ok: true, changes: by === "apps" ? await loadAppChanges(supabase, userId) : (await loadRecentRows(supabase, userId)).map(toView) };
  } catch (error) {
    console.error("Assistant changes", (error as Error)?.message);
    return { ok: false, message: "Nie udało się wczytać zmian. Spróbuj ponownie." };
  }
}
