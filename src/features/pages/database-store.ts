"use client";

// The database engine on the web: server actions, sonner notices and a refresh through Next.
import { toast } from "sonner";

import { showLimit } from "@/features/plan/limits";

import * as pageActions from "./actions";
import { createDatabaseEngine, type DatabaseHost } from "./database-engine";
import * as docActions from "./doc-actions";
import type { LoadedDatabase } from "./load-page";

export type { DatabaseEngine, DatabaseStart, DatabaseStore } from "./database-engine";

// Without a network Next turns a refresh into a full reload, which would lose unsaved text, so this waits for a
// response first
export async function whenOnline() {
  while (!(await fetch("/favicon.ico", { method: "HEAD", cache: "no-store" }).catch(() => null))) await new Promise((ok) => setTimeout(ok, 5000));
}

const notices: DatabaseHost["notices"] = {
  show: (message) => void toast(message),
  error: (message) => void toast.error(message, { id: "pages-error" }),
  limit: showLimit,
};

export const createDatabaseStore = (data: LoadedDatabase, today: string, refresh: () => void, ready?: Promise<boolean>) =>
  createDatabaseEngine(data, today, { server: { ...pageActions, ...docActions }, notices, refresh, whenOnline }, ready);
