import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { siteOrigin } from "@/features/auth/account";
import { toneOf } from "@/features/assistant/memory/tones";
import { reachOf, type Reach } from "@/features/mcp/connection";
import { isAppToken } from "@/lib/auth/bearer";
import { markReadOnly, readOnlyFetch } from "@/lib/supabase/read-only";
import { createClient } from "@/lib/supabase/server";
import { createTokenClient } from "@/lib/supabase/token-client";
import type { Database } from "@/types/database";
import { PROGRAM_CLIENT_ID, PROGRAM_CONSENT_VERSION } from "./consent";
import { PROGRAM_HEADER, type RefusalCode } from "./protocol";
import { isDesktopAiFor, isDesktopAiOn } from "./switch";

export type Program = { connection: Reach; account: { name: string | null } };

const NO_STORE = { "Cache-Control": "no-store" };
export const reply = (body: object, status = 200) => Response.json(body, { status, headers: NO_STORE });
export const refuse = (status: number, code: RefusalCode) => reply({ code }, status);

export const firstName = (displayName: string | null | undefined): string | null => displayName?.trim().split(/\s+/)[0] || null;

// The open consent of the conversation in the desktop app, as the query for one row
export const openProgram = (supabase: SupabaseClient<Database>, userId: string) =>
  supabase
    .from("mcp_connections")
    .select("id, read_modules, change_modules, created_at, about_person")
    .eq("user_id", userId)
    .eq("client_id", PROGRAM_CLIENT_ID)
    .is("ended_at", null)
    .gte("consent_version", PROGRAM_CONSENT_VERSION)
    .maybeSingle();

// Who asks from the desktop app, by the session cookie of its window, or the refusal. Everything is read again with each
// request: the account in the window, the consent and the switch can change in the middle of a conversation.
async function readProgram(request: Request): Promise<Program | Response> {
  if (!isDesktopAiOn()) return refuse(404, "off");
  const site = await siteOrigin();
  if (request.headers.get("host") !== new URL(site).host) return refuse(404, "off");
  // Another site must not ask with the cookies of the person. A browser sends no Origin with its own GET.
  const origin = request.headers.get("origin");
  if (request.headers.get(PROGRAM_HEADER) !== "1" || (origin === null ? request.method !== "GET" : origin !== site)) return refuse(400, "invalid");

  const cookies = await createClient({ anyState: true });
  const { data: auth, error } = await cookies.auth.getUser();
  if (!auth.user) {
    // An outage is not a lost session
    if (error?.status && (error.status >= 500 || error.status === 429)) throw new Error(`Desktop AI session: ${error.status}`);
    if (error?.name === "AuthRetryableFetchError") throw new Error("Desktop AI session: no answer");
    return refuse(401, "signed-out");
  }
  const userId = auth.user.id;
  const token = (await cookies.auth.getSession()).data.session?.access_token;
  // A connected app has a way of its own, /api/mcp
  if (!token || isAppToken(token)) return refuse(401, "signed-out");
  if (!isDesktopAiFor(userId)) return refuse(404, "off");

  const supabase = markReadOnly(createTokenClient(token, null, { fetch: readOnlyFetch }));
  const [row, profile, settings] = await Promise.all([
    openProgram(supabase, userId),
    supabase.from("profiles").select("display_name, modules, health_consent, health_consent_at, weight_kg, age_confirmed_at, adult_confirmed_at, deletion_requested_at").eq("user_id", userId).maybeSingle(),
    supabase.from("assistant_settings").select("tone").eq("user_id", userId).maybeSingle(),
  ]);
  const failed = row.error ?? profile.error ?? settings.error;
  if (failed) throw new Error(`Desktop AI connection: ${failed.code}`);
  if (!profile.data || profile.data.deletion_requested_at || !profile.data.age_confirmed_at) return refuse(403, "not-connected");
  if (!profile.data.adult_confirmed_at) return refuse(403, "not-adult");
  if (!row.data) return refuse(403, "not-connected");
  return {
    connection: { id: row.data.id, supabase, changer: createTokenClient(token, null), userId, ...reachOf(row.data, profile.data), tone: toneOf(settings.data) },
    account: { name: firstName(profile.data.display_name) },
  };
}

// Every route of /api/program goes through this
export async function withProgram(request: Request, work: (program: Program) => Promise<Response>): Promise<Response> {
  try {
    const program = await readProgram(request);
    return program instanceof Response ? program : await work(program);
  } catch (error) {
    // Our own messages hold only codes; any other can quote the data
    console.error("Desktop AI request failed", error instanceof Error && error.message.startsWith("Desktop AI") ? error.message : (error as Error)?.name);
    return refuse(503, "failed");
  }
}

// The body as JSON, or the refusal. Read in parts, because the length in the header may be missing or false.
export async function readBody(request: Request, maxBytes: number): Promise<{ json: unknown } | Response> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > maxBytes) return refuse(413, "too-long");
    parts.push(part);
  }
  try {
    return { json: JSON.parse(Buffer.concat(parts).toString("utf8")) };
  } catch {
    return refuse(400, "invalid");
  }
}
