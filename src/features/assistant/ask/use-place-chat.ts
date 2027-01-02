import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";

import type { AssistantChat } from "../use-assistant-chat";

// Which conversation belongs to which place: a new place starts a new one, a place asked about before goes back to its
// own. key: of the open place, null while no bubble is open. askedFrom: the place whose first question waits for the id
// of its conversation.
export function usePlaceChat(chat: AssistantChat, key: string | null, fieldRef: RefObject<HTMLTextAreaElement | null>): { askedFrom: string | null; askFrom: () => void } {
  const { refresh } = useRouter();
  const { open, openNew, openId, running, subscribe, getState, setDraft } = chat;
  const conversationOf = useRef(new Map<string, string>());
  // The ref for the store, the state for the screen
  const askedFromRef = useRef<string | null>(null);
  const [askedFrom, setAskedFrom] = useState<string | null>(null);
  const shownKey = useRef(key);

  useLayoutEffect(() => {
    shownKey.current = key;
    if (key === null) return;
    const id = conversationOf.current.get(key);
    if (id) open(id);
    else openNew();
    fieldRef.current?.focus({ preventScroll: true });
  }, [key, open, openNew, fieldRef]);

  // From the run, not from what is open: the bubble may already show another place
  useEffect(
    () =>
      subscribe(() => {
        const from = askedFromRef.current;
        const { running: now } = getState();
        if (!from || (now && !now.conversationId)) return;
        askedFromRef.current = null;
        setAskedFrom(null);
        // Refused or lost before the id
        if (!now?.conversationId) return;
        conversationOf.current.set(from, now.conversationId);
        // The list of conversations has to show it
        refresh();
        // The chat opens a new conversation where it was asked, which is now the other place. What is typed there stays.
        if (shownKey.current === from || getState().openId !== now.conversationId) return;
        const typed = getState().drafts[now.conversationId]?.text;
        openNew();
        if (typed) setDraft(typed);
      }),
    [subscribe, getState, refresh, openNew, setDraft],
  );

  return {
    askedFrom,
    // Call it just before a question is sent
    askFrom() {
      if (openId || running) return;
      askedFromRef.current = key;
      setAskedFrom(key);
    },
  };
}
