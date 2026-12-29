import { NextResponse } from "next/server";

// A redirect inside the app from a route. NextResponse.redirect needs a full address, and behind our proxy the request
// carries the server's internal one (http://0.0.0.0:3000), where the session cookies do not reach.
export const redirectTo = (path: string) => new NextResponse(null, { status: 307, headers: { Location: path } });
