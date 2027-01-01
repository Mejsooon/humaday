"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, MessageCircle, Plus } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/controls";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Bubble } from "@/features/assistant/answer-message";
import type { ChatConversation } from "@/features/assistant/chat-core";
import { dayTitle, localDate } from "@/features/assistant/chat-texts";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import type { ConversationSummary } from "@/features/assistant/load-conversations";
import { currentText } from "@/features/assistant/step-lines";
import { useAssistantChat, windowAddress, type AssistantChat } from "@/features/assistant/use-assistant-chat";
import type { AiBridge } from "@/lib/desktop";
import { kindOfName, splitNames } from "../attachments";
import { FIRST_TITLE } from "../greeting";
import { areFilesGone, CONNECT_HREF, NO_USAGE, PROGRAM_HOME, programHost, settled } from "../program-host";
import { CLAUDE } from "./ai-info";
import { AiTile } from "./ai-tile";
import { ConversationsPopover } from "./conversations-popover";
import { FileChips } from "./file-chips";
import { ProgramComposer } from "./program-composer";
import { PILL, ProgramMessage } from "./program-message";
import { useAiBridgeOrLeave } from "./use-ai-bridge";
import { useDraftFiles } from "./use-draft-files";

const TITLE = "Asystent";
// The program is listed there with the connected apps
const SETTINGS_HREF = "/ustawienia/polaczenia";
const READY_ANSWERS = ["Brak czasu", "Brak energii", "Nie wiem, co dalej", "Nic, chcę tylko planować"];
const SUGGESTIONS = ["Co mam dziś w planie?", "Kiedy mam wolny czas w tym tygodniu?", "Pomóż mi zaplanować jutro", "Co przełożyć, żeby mieć luźniej?"];
// Closer to the bottom than this counts as being there
const BOTTOM_PX = 40;

export type ProgramChatData = { connected: boolean; greeting: string; conversations: ConversationSummary[]; clock: ChatClock };

const ReceiveContext = createContext<((conversation: ChatConversation & { id: string }) => void) | null>(null);

// What /asystent/<id> renders. The chat itself is in the layout, so an answer survives the new address.
export function LoadedProgramConversation({ conversation }: { conversation: ChatConversation & { id: string } }) {
  const receive = useContext(ReceiveContext);
  useLayoutEffect(() => receive?.(conversation), [receive, conversation]);
  return null;
}

export function ProgramChat({ data, children }: { data: ProgramChatData; children: ReactNode }) {
  const bridge = useAiBridgeOrLeave();
  if (!bridge) return <ModuleHeader title={TITLE} />;
  if (!data.connected) return <NotConnected />;
  return (
    <Connected data={data} bridge={bridge}>
      {children}
    </Connected>
  );
}

function NotConnected() {
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-white">
      <ModuleHeader title={TITLE} />
      <div className="grid flex-1 place-items-center p-6">
        <div className="w-full max-w-[460px]">
          <h2 className="m-0 font-[family-name:var(--font-heading)] text-[22px] leading-7 font-medium">Połącz AI, żeby tu rozmawiać</h2>
          <p className="mt-2 mb-5 text-sm leading-5 text-[#52525b]">Zapytasz o swój dzień i zmienisz go w rozmowie. AI działa na Twoim koncie, a Humaday nic za nie nie pobiera.</p>
          <Link href={CONNECT_HREF} className="flex items-center gap-3.5 rounded-[10px] border border-input bg-white px-4 py-3.5 text-foreground no-underline shadow-[0_1px_2px_rgba(0,0,0,.05)] outline-none hover:bg-[#fafaf9] focus-visible:shadow-focus">
            <AiTile ai={CLAUDE} />
            <span className="min-w-0 flex-1">
              <b className="block text-[14.5px] leading-[21px] font-medium">{CLAUDE.name}</b>
              <small className="block text-[13px] leading-[18px] text-[#52525b]">{CLAUDE.plan}</small>
            </span>
            <ChevronRight size={16} aria-hidden="true" className="flex-none text-muted-foreground" />
          </Link>
          <p className="mt-4 mb-0 text-[13px] leading-[18px] text-muted-foreground">Reszta Humaday działa bez AI.</p>
        </div>
      </div>
    </div>
  );
}

function Connected({ data: { conversations, clock, greeting }, bridge, children }: { data: ProgramChatData; bridge: AiBridge; children: ReactNode }) {
  const ai = CLAUDE;
  const router = useRouter();
  const chat = useAssistantChat({
    conversations,
    usage: NO_USAGE,
    today: clock.today,
    makeHost: (refresh) => programHost({ bridge, ai, refresh, openConnect: () => {
          // The answer can come after the person has gone to another screen
          if (window.location.pathname.startsWith(PROGRAM_HOME)) router.push(CONNECT_HREF);
        }, address: windowAddress, showError: (text) => void toast.error(text), showNote: (text) => void toast(text) }),
  });
  const { openId, conversation, entries, greet, receive } = chat;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const focusField = () => fieldRef.current?.focus();
  const files = useDraftFiles(chat, bridge.files === true, focusField);
  const [deleting, setDeleting] = useState<ConversationSummary | null>(null);
  // Next keeps the left screen in <Activity>, and a question about deleting must not wait there
  useLayoutEffect(() => () => setDeleting(null), []);

  const isFirst = entries.length === 0 && !openId;
  useLayoutEffect(() => {
    if (isFirst && !conversation) greet(FIRST_TITLE, greeting);
  }, [isFirst, conversation, greet, greeting]);
  const [receiveSettled] = useState(() => (loaded: ChatConversation & { id: string }) => receive({ ...loaded, ...settled(loaded) }));

  const title = conversation?.title ?? entries.find((e) => e.id === openId)?.title ?? (openId ? "Rozmowa" : TITLE);
  const canAsk = !chat.running && (!openId || conversation !== null);
  const last = conversation?.messages.at(-1);
  const step = last?.status === "pending" ? currentText(last.steps) : "";
  const isFresh = !openId && !conversation;

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-white">
      <span role="status" className="sr-only">
        {chat.announcement || step}
      </span>
      <ModuleHeader
        title={title}
        {...(title !== TITLE && { webParent: TITLE, webParentHref: PROGRAM_HOME })}
        webAction={
          <>
            <ConversationsPopover
              entries={entries}
              openId={openId}
              clock={clock}
              onOpen={(id) => {
                chat.open(id);
                focusField();
              }}
              onDelete={setDeleting}
            />
            <Button asChild variant="outline">
              <Link href={SETTINGS_HREF}>Ustawienia AI</Link>
            </Button>
            <Button
              type="button"
              onClick={() => {
                chat.openNew();
                focusField();
              }}
              className="gap-1.5"
            >
              <Plus aria-hidden="true" />
              Nowa rozmowa
            </Button>
          </>
        }
      />
      <section aria-label={title} {...files.dropArea} className="relative flex min-h-0 flex-1 flex-col">
        {files.isOver && (
          <div className="pointer-events-none absolute inset-0 z-30 m-3 flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brand bg-[rgba(246,250,247,.94)] text-center text-[#2f5239]">
            <b className="text-base leading-6 font-semibold">Upuść pliki tutaj</b>
            <span className="text-[13.5px] leading-5 text-[#52525b]">Zdjęcia, PDF, Word, Excel i tekst. Do 10 plików, każdy do 10 MB.</span>
          </div>
        )}
        {conversation ? (
          <Messages conversation={conversation} chat={chat} clock={clock} bridge={bridge} canAsk={canAsk} focusField={focusField} />
        ) : openId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <p role={chat.loadFailed ? "alert" : "status"} className="m-0">
              {chat.loadFailed ? "Nie udało się wczytać rozmowy." : "Wczytuję rozmowę…"}
            </p>
            {chat.loadFailed && (
              <Button type="button" variant="outline" size="sm" onClick={chat.reload}>
                Spróbuj ponownie
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <span aria-hidden="true" className="mb-1 grid size-10 place-items-center rounded-[10px] border border-border bg-white text-[#3f3f46] shadow-[0_1px_2px_rgba(0,0,0,.05)]">
              <MessageCircle size={18} />
            </span>
            <h2 className="m-0 font-[family-name:var(--font-heading)] text-base leading-6 font-medium">O co chcesz zapytać?</h2>
            <p className="m-0 max-w-[420px] text-sm leading-5 text-muted-foreground">{`${ai.name} sam dobierze dane z tego, na co pozwalasz. Możesz też poprosić o zmianę w planie.`}</p>
          </div>
        )}
        <ProgramComposer chat={chat} ai={ai} fieldRef={fieldRef} canAsk={canAsk} files={files}>
          {isFresh && !isFirst && <Pills label="Podpowiedzi" texts={SUGGESTIONS} chat={chat} canAsk={canAsk} focusField={focusField} />}
        </ProgramComposer>
      </section>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Usunąć rozmowę na zawsze?"
        description={`„${deleting?.title}” nie trafi do Kosza i zniknie ze wszystkich urządzeń. Zmiany w planie, które z niej wyszły, zostają.`}
        confirmLabel="Usuń rozmowę"
        hasTrash={false}
        onConfirm={() => {
          if (!deleting) return;
          setDeleting(null);
          void chat.remove(deleting.id);
          // After the dialog has given the focus back
          setTimeout(focusField);
        }}
      />
      <ReceiveContext.Provider value={receiveSettled}>{children}</ReceiveContext.Provider>
    </div>
  );
}

const Pills = ({ label, texts, chat, canAsk, focusField, className = "" }: { label: string; texts: string[]; chat: AssistantChat; canAsk: boolean; focusField: () => void; className?: string }) => (
  <div role="group" aria-label={label} className={`flex flex-wrap gap-1.5 ${className}`}>
    {texts.map((text) => (
      <button
        key={text}
        type="button"
        disabled={!canAsk}
        onClick={() => {
          chat.send(text);
          focusField();
        }}
        className={PILL}
      >
        {text}
      </button>
    ))}
  </div>
);

function Question({ saved }: { saved: string }) {
  const { text, names } = splitNames(saved);
  return (
    <div className="flex max-w-[80%] flex-col items-end gap-1.5 self-end">
      {names.length > 0 && <FileChips label="Dołączone pliki" files={names.map((name, i) => ({ id: String(i), name, note: kindOfName(name) }))} className="justify-end" />}
      <Bubble>{text}</Bubble>
    </div>
  );
}

function Messages({ conversation: { messages, changes }, chat, clock, bridge, canAsk, focusField }: { conversation: ChatConversation; chat: AssistantChat; clock: ChatClock; bridge: AiBridge; canAsk: boolean; focusField: () => void }) {
  const { openId, running } = chat;
  const boxRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const shownId = useRef(openId);
  const asking = running !== null && running.messageId === null && running.conversationId === openId;

  // New text moves the view only when the end is in sight; an own question and another conversation always do
  useLayoutEffect(() => {
    if (asking || shownId.current !== openId) atBottom.current = true;
    shownId.current = openId;
    const box = boxRef.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  }, [messages, changes, openId, asking]);

  return (
    <div
      ref={boxRef}
      // For scrolling with the keyboard
      tabIndex={0}
      role="region"
      aria-label="Wiadomości"
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        atBottom.current = scrollHeight - scrollTop - clientHeight < BOTTOM_PX;
      }}
      className="min-h-0 flex-1 overflow-auto px-7 pt-7 pb-5 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--brand)]"
    >
      <TooltipProvider>
        <div className="mx-auto flex max-w-[720px] flex-col gap-[22px] text-sm leading-[22px]">
          {messages.map((message, i) => (
            <div key={message.id} className="flex flex-col gap-[22px]">
              {(i === 0 || localDate(messages[i - 1].createdAt, clock.timezone) !== localDate(message.createdAt, clock.timezone)) && <div className="self-center text-xs leading-5 text-muted-foreground">{dayTitle(message.createdAt, clock)}</div>}
              {message.role === "user" ? (
                <Question saved={message.text} />
              ) : (
                <ProgramMessage
                  message={message}
                  changes={changes.filter((c) => c.messageId === message.id)}
                  ai={CLAUDE}
                  bridge={bridge}
                  chat={chat}
                  clock={clock}
                  isLast={i === messages.length - 1}
                  canAsk={canAsk}
                  filesGone={areFilesGone(openId, messages)}
                  onRetry={() => {
                    chat.retry();
                    focusField();
                  }}
                >
                  {/* Under the greeting, until the first question */}
                  {!openId && messages.length === 1 && <Pills label="Gotowe odpowiedzi" texts={READY_ANSWERS} chat={chat} canAsk={canAsk} focusField={focusField} className="mt-1" />}
                </ProgramMessage>
              )}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </div>
  );
}
