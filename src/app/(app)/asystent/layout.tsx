import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { ModuleHeader } from "@/components/shell/module-header";
import { loadDesktopAi } from "@/features/desktop-ai/load-desktop-ai";
import { ProgramChat } from "@/features/desktop-ai/screens/program-chat";
import { requireProgram } from "@/features/desktop-ai/screens/require-program";

async function Chat({ children }: { children: ReactNode }) {
  await connection();
  const { supabase, user } = await requireProgram();
  const data = await loadDesktopAi(supabase, user.id);
  if (!data) redirect("/dzis");
  const { connected, greeting, conversations, clock } = data;
  // key: on a shared computer a hidden screen must not keep the texts of another person
  return (
    <ProgramChat key={user.id} data={{ connected, greeting, conversations, clock }}>
      {children}
    </ProgramChat>
  );
}

// The whole screen is here and not in the pages, so an answer survives the change of the address to /asystent/<id>
export default function AssistantLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ModuleHeader title="Asystent" />}>
      <Chat>{children}</Chat>
    </Suspense>
  );
}
