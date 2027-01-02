"use server";

import { headers } from "next/headers";

import type { ReadModule } from "@/features/assistant/sources";
import { createClient } from "@/lib/supabase/server";
import { mcpOrigin } from "./config";
import { appAt } from "./connect-path";
import { readConnectRequest } from "./connect-request";
import { MCP_CONSENT_VERSION, pickModules } from "./consent";

export type ConnectResult = { ok: true; address: string } | { ok: false; message: string };
const LIST_CHANGED = { ok: false, message: "Lista modułów się zmieniła. Odśwież stronę i zaznacz je jeszcze raz." } as const;
const FAILED = { ok: false, message: "Nie udało się połączyć. Spróbuj ponownie." } as const;
const EXPIRED = { ok: false, message: "Ta prośba o połączenie jest już nieważna. Zacznij łączenie jeszcze raz." } as const;

const failedAfter = (hadOne: boolean) => (hadOne ? ({ ok: false, message: "Nie udało się połączyć, a poprzednie połączenie zostało zakończone. Zacznij łączenie jeszcze raz w aplikacji." } as const) : FAILED);

// The browser sends only the id and the modules; who asks and where it goes back is read again from Supabase
export async function approveConnection(input: { id: string; read: ReadModule[]; change: ReadModule[]; health: boolean; about?: boolean }): Promise<ConnectResult> {
  if (!input) return FAILED;
  if (!(await mcpOrigin({ headers: await headers() }))) return FAILED;
  try {
    const supabase = await createClient();
    const request = await readConnectRequest(supabase, input.id);
    if (request.kind !== "ask") return EXPIRED;

    // The form asks for the health consent itself, so it is missing only when the account got its own after the screen was opened
    const picked = pickModules(request.modules, input);
    if (!picked) return LIST_CHANGED;
    const { read, change } = picked;

    // The connection comes first: the app calls the moment it is approved. A new consent ends the ones before.
    // By name: Claude registers as a new client each time it is added, so the old one would keep its modules.
    const ended_at = new Date().toISOString();
    const before = await supabase.from("mcp_connections").update({ ended_at }).eq("client_name", request.app.name).is("ended_at", null).select("client_id");
    if (before.error) return FAILED;
    const added = await supabase
      .from("mcp_connections")
      .insert({ client_id: request.clientId, client_name: request.app.name, read_modules: read, change_modules: change, consent_version: MCP_CONSENT_VERSION, about_person: request.asksAbout && input.about === true })
      .select("id")
      .single();
    if (added.error) return failedAfter(before.data.length > 0);

    // An app only reads until a change is planned, so the starting categories have to exist before the first dictated expense
    if (read.includes("money")) {
      const { error } = await supabase.rpc("ensure_money", { p_month: `${new Date().toISOString().slice(0, 7)}-01` });
      // The app is then told to ask for one visit to that screen
      if (error) console.error("Starting money categories not created", error.code);
    }

    const approved = await supabase.auth.oauth.approveAuthorization(input.id).catch(() => null);
    const address = approved?.data?.redirect_url;
    if (!address || !appAt(address)) {
      await supabase.from("mcp_connections").update({ ended_at }).eq("id", added.data.id).is("ended_at", null);
      return failedAfter(before.data.length > 0);
    }
    // Our database refuses the old clients already; this also ends their sessions
    const old = new Set(before.data.map(({ client_id }) => client_id).filter((client) => client !== request.clientId));
    await Promise.allSettled([...old].map((clientId) => supabase.auth.oauth.revokeGrant({ clientId })));
    return { ok: true, address };
  } catch (error) {
    console.error("MCP connect", error instanceof Error ? error.message : "unknown");
    return FAILED;
  }
}

export async function denyConnection(id: string): Promise<ConnectResult> {
  if (!(await mcpOrigin({ headers: await headers() }))) return FAILED;
  try {
    const supabase = await createClient();
    if ((await readConnectRequest(supabase, id)).kind !== "ask") return EXPIRED;
    const { data, error } = await supabase.auth.oauth.denyAuthorization(id);
    return error || !appAt(data.redirect_url) ? { ok: false, message: "Nie udało się anulować. Możesz zamknąć tę kartę, nic nie udostępniono." } : { ok: true, address: data.redirect_url };
  } catch {
    return { ok: false, message: "Nie udało się anulować. Możesz zamknąć tę kartę, nic nie udostępniono." };
  }
}
