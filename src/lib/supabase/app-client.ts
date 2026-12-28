import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

// The actions of the app make their own client from the request. A token of a connected app (MCP) works only with our
// secret, so while its change is carried out they get the client of that connection.
const appClient = new AsyncLocalStorage<SupabaseClient<Database>>();
export const runAsApp = <T>(client: SupabaseClient<Database>, work: () => Promise<T>): Promise<T> => appClient.run(client, work);
export const currentAppClient = () => appClient.getStore();
