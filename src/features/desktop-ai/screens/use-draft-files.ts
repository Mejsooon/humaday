import { useEffect, useRef, useState, type DragEvent } from "react";

import type { AssistantChat } from "@/features/assistant/use-assistant-chat";
import { joinFiles } from "../attachments";
import { readFiles } from "../read-files";

const hasFiles = (data: DataTransfer | null) => data?.types.includes("Files") ?? false;

// The files of the question that is being written. enabled: older programs cannot take them
export function useDraftFiles(chat: AssistantChat, enabled: boolean, focusField: () => void) {
  const queue = useRef(Promise.resolve());
  const [reading, setReading] = useState(0);
  const [isOver, setIsOver] = useState(false);

  // A file dropped outside the conversation does nothing, instead of opening in place of the app
  useEffect(() => {
    if (!enabled) return;
    const refuse = (event: globalThis.DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", refuse);
    window.addEventListener("drop", refuse);
    return () => {
      window.removeEventListener("dragover", refuse);
      window.removeEventListener("drop", refuse);
    };
  }, [enabled]);

  function add(files: File[]) {
    if (files.length === 0) return;
    const before = chat.getState().openId;
    setReading((n) => n + 1);
    queue.current = queue.current.then(async () => {
      const added = await readFiles(files, chat.draftFiles());
      const { openId, running } = chat.getState();
      // Not into a conversation opened in the meantime, unless it is this one, which has just got its id
      if (openId === before || (before === null && running?.conversationId === openId)) {
        // A refused question could have brought its files back in the meantime
        const present = chat.draftFiles();
        const all = joinFiles(present, added);
        chat.setDraftFiles(all);
        const names = all.slice(present.length).filter(({ file }) => file).map(({ name }) => name);
        if (names.length > 0) chat.say(`Dodano: ${names.join(", ")}`);
      }
      setReading((n) => n - 1);
    });
    focusField();
  }

  function remove(id: string) {
    const files = chat.draftFiles();
    chat.setDraftFiles(files.filter((file) => file.id !== id));
    chat.say(`Usunięto: ${files.find((file) => file.id === id)?.name}`);
    focusField();
  }

  const dropArea = enabled && {
    onDragOver(event: DragEvent) {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setIsOver(true);
    },
    onDragLeave(event: DragEvent) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
    },
    onDrop(event: DragEvent) {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      setIsOver(false);
      add([...event.dataTransfer.files]);
    },
  };

  return { enabled, isReading: reading > 0, isOver, add, remove, dropArea };
}
export type DraftFiles = ReturnType<typeof useDraftFiles>;
