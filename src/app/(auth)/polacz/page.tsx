import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { mcpOrigin } from "@/features/mcp/config";
import { AlreadyConnected, ConnectForm, NotConnected } from "@/features/mcp/connect-form";
import { readConnectRequest } from "@/features/mcp/connect-request";
import { APP_NAME } from "@/lib/brand";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: `Połącz aplikację — ${APP_NAME}` };

async function Screen({ searchParams }: { searchParams: PageProps<"/polacz">["searchParams"] }) {
  await connection();
  if (!(await mcpOrigin({ headers: await headers() }))) notFound();
  const id = (await searchParams).authorization_id;
  const request = await readConnectRequest(await createClient(), id);
  if (request.kind === "connected") return <AlreadyConnected app={request.app} address={request.address} />;
  if (request.kind === "expired") return <NotConnected host={null} />;
  if (request.kind === "unknown") return <NotConnected host={request.host} />;
  const { app, email, modules, asksAbout, isFree } = request;
  return <ConnectForm id={id as string} app={app} email={email} modules={modules} asksAbout={asksAbout} isFree={isFree} />;
}

export default function ConnectPage(props: PageProps<"/polacz">) {
  return (
    <Suspense fallback={null}>
      <Screen searchParams={props.searchParams} />
    </Suspense>
  );
}
