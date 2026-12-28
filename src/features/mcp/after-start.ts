import "server-only";

import { cookies } from "next/headers";

import { CONNECT_COOKIE, connectPath, isRequestId } from "./connect-path";
import { isMcpOn } from "./switch";

// Where to go at the end of the start screens. The redirect of a Server Action does not pass through the proxy, so the
// request of an app that waits for this person is taken up here.
export async function pathAfterStart(): Promise<string> {
  if (!isMcpOn()) return "/dzis";
  const store = await cookies();
  const id = store.get(CONNECT_COOKIE)?.value;
  if (!isRequestId(id)) return "/dzis";
  store.delete(CONNECT_COOKIE);
  return connectPath(id);
}
