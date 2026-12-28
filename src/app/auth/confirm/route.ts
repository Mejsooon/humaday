import type { NextRequest } from "next/server";

import { findLinkType } from "@/lib/auth/link-types";
import { redirectTo } from "@/lib/auth/redirect-to";

// Link from an email (templates in supabase/templates). It only opens the screen with a button: the token is used after
// the click (confirmLink), so mail scanners and link previews do not use it up.
export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = findLinkType(searchParams.get("type"));

  // The "Link wygasł" screen; only signup and recovery can be sent again
  if (!tokenHash || !type) {
    return redirectTo(`/link-wygasl?type=${type === "recovery" ? "recovery" : "signup"}`);
  }
  return redirectTo(`/potwierdz?${new URLSearchParams({ token_hash: tokenHash, type })}`);
}
