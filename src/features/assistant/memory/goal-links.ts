// The things of the app that goals point at. Read with the rights of the person, so a foreign id shows nothing, and a
// deleted thing leaves its goal without a link.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { IsoDate } from "@/components/controls/calendar-math";
import type { Database } from "@/types/database";
import type { LinkKind } from "./goals";
import type { MemoryView } from "./memory-store";

type Db = SupabaseClient<Database>;
// on: the deadline of a project or a course, the first day of a trip. balance: of an account whose balance is known
export type GoalLink = { name: string; on?: IsoDate | null; balance?: number; budget?: number };
export type LinkOptions = Partial<Record<LinkKind, { id: string; name: string }[]>>;
type Item = GoalLink & { id: string };

// ids: only these, and otherwise what can be chosen for a new goal
async function readKind(supabase: Db, userId: string, kind: LinkKind, today: IsoDate, ids?: string[]): Promise<Item[]> {
  const checked = <T>({ data, error }: { data: T[] | null; error: { code: string } | null }): T[] => {
    if (error) throw new Error(`Assistant goal links: ${error.code}`);
    return data ?? [];
  };
  switch (kind) {
    case "habit": {
      const query = supabase.from("habits").select("id, name").eq("user_id", userId).order("name");
      return checked(await (ids ? query.in("id", ids) : query));
    }
    case "template": {
      const query = supabase.from("workout_templates").select("id, name").eq("user_id", userId).order("name");
      return checked(await (ids ? query.in("id", ids) : query));
    }
    case "project": {
      const query = supabase.from("projects").select("id, title, due_on").eq("user_id", userId).is("deleted_at", null).order("title");
      return checked(await (ids ? query.in("id", ids) : query.is("finished_on", null))).map((p) => ({ id: p.id, name: p.title, on: p.due_on }));
    }
    case "course": {
      const query = supabase.from("learn_courses").select("id, title, due").eq("user_id", userId).is("deleted_at", null).order("title");
      return checked(await (ids ? query.in("id", ids) : query.is("finished_on", null))).map((c) => ({ id: c.id, name: c.title, on: c.due }));
    }
    case "trip": {
      const query = supabase.from("trips").select("id, title, start_date, budget").eq("user_id", userId).is("deleted_at", null).order("start_date");
      return checked(await (ids ? query.in("id", ids) : query.gte("end_date", today))).map((t) => ({ id: t.id, name: t.title, on: t.start_date, budget: t.budget }));
    }
    case "account": {
      const query = supabase.from("money_accounts").select("id, name").eq("user_id", userId).is("deleted_at", null).order("position");
      const [accounts, balances] = await Promise.all([ids ? query.in("id", ids) : query.is("archived_at", null), ids ? supabase.rpc("money_balances", { p_at: today }) : { data: [], error: null }]);
      const known = new Map(checked<{ account_id: string; balance: number }>(balances).map((b) => [b.account_id, b.balance]));
      return checked(accounts).map((a) => ({ ...a, balance: known.get(a.id) }));
    }
  }
}

// By the id of the memory
export async function loadGoalLinks(supabase: Db, userId: string, goals: MemoryView[], today: IsoDate): Promise<Map<string, GoalLink>> {
  const linked = goals.filter((goal) => goal.linkKind && goal.linkId);
  const kinds = [...new Set(linked.map((goal) => goal.linkKind!))];
  const found = new Map((await Promise.all(kinds.map((kind) => readKind(supabase, userId, kind, today, linked.filter((g) => g.linkKind === kind).map((g) => g.linkId!))))).flat().map((item) => [item.id, item]));
  return new Map(linked.flatMap((goal) => (found.has(goal.linkId!) ? [[goal.id, found.get(goal.linkId!)!] as const] : [])));
}

export async function loadLinkOptions(supabase: Db, userId: string, today: IsoDate, kinds: LinkKind[]): Promise<LinkOptions> {
  return Object.fromEntries(await Promise.all(kinds.map(async (kind) => [kind, (await readKind(supabase, userId, kind, today)).map(({ id, name }) => ({ id, name }))])));
}
