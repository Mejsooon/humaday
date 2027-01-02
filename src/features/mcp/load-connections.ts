import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { todayIso, type IsoDate } from "@/components/controls/calendar-math";
import { addDays } from "@/features/calendar/view-range";
import { localDate } from "@/features/assistant/chat-texts";
import type { AccountModule } from "@/features/modules/model";
import { PROGRAM_CLIENT_ID, PROGRAM_CONSENT_VERSION, PROGRAM_NAME } from "@/features/desktop-ai/consent";
import { isPlan, type Plan } from "@/features/plan/limits";
import type { Database } from "@/types/database";
import type { AppName } from "./connect-path";
import { connectModules, healthForApp, MCP_CONSENT_VERSION } from "./consent";

// read, change: the names of the modules it reaches now. closed: the health data it does not reach.
// needsConsent: because the account has no consent to them; otherwise that consent is newer than the connection.
// outdated: agreed to an older text, so the app is not let in until it is connected again.
export type ConnectedApp = { id: string; outdated: boolean; name: AppName | typeof PROGRAM_NAME; read: string[]; change: string[]; closed: string[]; needsConsent: boolean; since: string };
export type Connections = { plan: Plan; apps: ConnectedApp[]; used: number; resetsOn: string };

export function sinceText(createdAt: string, { timezone, today }: { timezone: string; today: IsoDate }): string {
  const date = localDate(createdAt, timezone);
  if (date >= today) return "dziś";
  return date === addDays(today, -1) ? "wczoraj" : date.split("-").reverse().join(".");
}

const isOutdated = ({ client_id, consent_version }: { client_id: string; consent_version: number }) => consent_version < (client_id === PROGRAM_CLIENT_ID ? PROGRAM_CONSENT_VERSION : MCP_CONSENT_VERSION);

// What Settings show about the connected apps and the monthly limit. Throws on a read error.
export async function loadConnections(supabase: SupabaseClient<Database>, userId: string, clock: { timezone: string; today: IsoDate }, now = new Date()): Promise<Connections> {
  // The database counts days in Polish time for everyone
  const month = todayIso("Europe/Warsaw", now).slice(0, 7);
  const [profile, connections, usage] = await Promise.all([
    supabase.from("profiles").select("modules, health_consent, health_consent_at, plan").eq("user_id", userId).maybeSingle(),
    supabase.from("mcp_connections").select("id, client_id, client_name, read_modules, change_modules, consent_version, created_at").eq("user_id", userId).is("ended_at", null).order("created_at", { ascending: true }),
    supabase.from("mcp_usage").select("changes").eq("user_id", userId).gte("day", `${month}-01`),
  ]);
  if (!profile.data || !connections.data || !usage.data) throw new Error(`Connections: ${(profile.error ?? connections.error ?? usage.error)?.code}`);

  const { modules, plan, ...consent } = profile.data;
  const needsConsent = consent.health_consent === false;
  const [year, monthNumber] = month.split("-").map(Number);
  return {
    plan: isPlan(plan) ? plan : "free",
    apps: connections.data.map((row) => {
      const health_consent = healthForApp(consent, row.created_at);
      const offered = connectModules({ modules: modules as AccountModule[], health_consent });
      const allowed = offered.filter(({ key }) => row.read_modules.includes(key));
      const open = allowed.filter(({ closed }) => !closed);
      return {
        id: row.id,
        outdated: isOutdated(row),
        // The consent screens save only these names
        name: row.client_name as ConnectedApp["name"],
        read: open.map(({ label }) => label),
        change: open.filter(({ key }) => row.change_modules.includes(key)).map(({ label }) => label),
        closed: health_consent === false ? allowed.flatMap(({ key, label, closed }) => (closed ? label : key === "habits" ? "sen" : [])) : [],
        needsConsent,
        since: sinceText(row.created_at, clock),
      };
    }),
    used: usage.data.reduce((sum, { changes }) => sum + changes, 0),
    resetsOn: new Date(Date.UTC(year, monthNumber, 1)).toLocaleDateString("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" }),
  };
}
