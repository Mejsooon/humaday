import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { after, connection } from "next/server";

import { LoadedConversation } from "@/features/assistant/chat-screen";
import { openConversationOf } from "@/features/assistant/nudges/start-nudge";
import { isAssistantInApp } from "@/features/assistant/in-app";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ id: string }>;

async function OpenConversation({ params }: { params: Params }) {
  await connection();
  // Older notifications still lead here
  if (!isAssistantInApp()) redirect("/dzis");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/logowanie");

  const { id } = await params;
  const conversation = await openConversationOf(supabase, user.id, id, after);
  // A missing conversation or someone else's
  if (!conversation) notFound();
  return <LoadedConversation conversation={conversation} />;
}

export default function ConversationPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <OpenConversation params={params} />
    </Suspense>
  );
}
