import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { loadProgramConversation } from "@/features/desktop-ai/load-desktop-ai";
import { LoadedProgramConversation } from "@/features/desktop-ai/screens/program-chat";
import { requireProgram } from "@/features/desktop-ai/screens/require-program";

type Params = Promise<{ id: string }>;

async function OpenConversation({ params }: { params: Params }) {
  await connection();
  const { supabase, user } = await requireProgram();
  const { id } = await params;
  const conversation = await loadProgramConversation(supabase, user.id, id);
  // A missing conversation or someone else's
  if (!conversation) notFound();
  return <LoadedProgramConversation conversation={{ ...conversation, id }} />;
}

export default function ConversationPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <OpenConversation params={params} />
    </Suspense>
  );
}
