import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { loadDesktopAi } from "@/features/desktop-ai/load-desktop-ai";
import { ConnectScreen } from "@/features/desktop-ai/screens/connect-screen";
import { requireProgram } from "@/features/desktop-ai/screens/require-program";

async function Connect() {
  await connection();
  const { supabase, user } = await requireProgram();
  const data = await loadDesktopAi(supabase, user.id);
  if (!data) redirect("/dzis");
  const { connected, isAdult, read, change, modules } = data;
  return <ConnectScreen key={user.id} data={{ connected, isAdult, read, change, modules }} />;
}

export default function ConnectPage() {
  return (
    <Suspense>
      <Connect />
    </Suspense>
  );
}
