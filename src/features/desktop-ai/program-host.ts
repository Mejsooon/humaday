// The host of the chat in the desktop app: the server keeps the questions and answers, and the program of the person on
// this computer writes them. Questions, answers and data never go to the console.
import * as actions from "@/features/assistant/actions";
import type { AskAbout } from "@/features/assistant/ask-about";
import type { ChatConversation, ChatEvent, ChatHost, ChatMessage, LoadedChat } from "@/features/assistant/chat-core";
import type { AssistantUsage, ConversationSummary } from "@/features/assistant/load-conversations";
import type { AiBridge, AiEnd, AiFile } from "@/lib/desktop";
import type { AiInfo } from "./screens/ai-info";
import { splitNames } from "./attachments";
import { keepOffer, refuseOffer } from "./offer-actions";
import { PROGRAM_HEADER, type AnswerBody, type AnswerReply, type QuestionBody, type QuestionReply } from "./protocol";

export const PROGRAM_HOME = "/asystent";
export const CONNECT_HREF = "/asystent/polacz";
export const SETTINGS_HREF = "/ustawienia/polaczenia";
// Connecting leads back to Settings
export const CONNECT_FROM_SETTINGS = `${CONNECT_HREF}?skad=ustawienia`;
// The last step of the start screens
export const CONNECT_FROM_START = `${CONNECT_HREF}?skad=start`;
const API = "/api/program/rozmowy";
// The questions are counted by the plan of the person, not by the app
export const NO_USAGE: AssistantUsage = { question: 0, plan: 0, spent: 0, resetsOn: "2000-01-01" };

const READ: Record<string, string> = { calendar: "Kalendarz", projects: "Projekty", sport: "Sport", habits: "Nawyki i sen", money: "Wydatki", learn: "Naukę", travel: "Podróże", food: "Odżywianie" };
// "Czytam Kalendarz, Projekty i Sport"
function stepText(tool: string, reads: string[]): string {
  if (tool === "change" || tool === "act") return "Zmieniam plan";
  if (tool === "about_person") return "Sprawdzam, co o Tobie wiem";
  if (tool === "suggest_memory") return "Sprawdzam, co warto zapamiętać";
  if (tool === "find_foods") return "Szukam produktów";
  if (reads.length === 0) return "Czytam Twoje dane";
  return `Czytam ${reads.length > 1 ? `${reads.slice(0, -1).join(", ")} i ${reads.at(-1)}` : reads[0]}`;
}

// A stopped text ends in the middle of a sentence
const cutText = (text: string) => text.trimEnd() && text.trimEnd().replace(/[,.]*$/, "…");

// Outside the host: Next unmounts a screen left long ago, but its answer goes on, and the next screen has to know of it.
// The last question of this window; ended: resolves when its answer is saved or the question was refused
type Asked = { stopped: boolean; isOver: boolean; ended: Promise<void> };
let current: Asked | null = null;
// Of the last stopped one: until then the server still has it as pending
let stopping = Promise.resolve();
// Answers that this window writes or has saved. Read as pending, they were only read too early.
const own = new Set<string>();

// The files of the last question, only here and only until it is answered, so that "Spróbuj ponownie" sends them again
let kept: { conversationId: string; text: string; files: AiFile[] } | null = null;
// After a reload, for example: the saved question has only the names
export const areFilesGone = (conversationId: string | null, messages: ChatMessage[]) => kept?.conversationId !== conversationId && splitNames(messages.findLast((m) => m.role === "user")?.text ?? "").names.length > 0;

function stopCurrent(bridge: AiBridge): Promise<void> {
  if (current && !current.isOver) {
    current.stopped = true;
    stopping = current.ended;
    void bridge.stop().catch(() => null);
  }
  return stopping;
}

// Only this window writes the answers, so after a reload a pending one is not being written any more
export function settled(conversation: ChatConversation): ChatConversation {
  return { ...conversation, messages: conversation.messages.map((m) => (m.status === "pending" && !own.has(m.id) ? { ...m, status: "error" } : m)) };
}

const post = (path: string, body: QuestionBody | AnswerBody) => fetch(path, { method: "POST", headers: { "content-type": "application/json", [PROGRAM_HEADER]: "1" }, body: JSON.stringify(body) });

// "missing" = no such conversation, null = it could not be read now
async function read<T>(path: string): Promise<{ value: T; serverNow: number } | "missing" | null> {
  try {
    const response = await fetch(path, { headers: { [PROGRAM_HEADER]: "1" } });
    if (response.status === 404) return "missing";
    return response.ok ? { value: (await response.json()) as T, serverNow: Date.parse(response.headers.get("date") ?? "") || Date.now() } : null;
  } catch {
    return null;
  }
}

// Twice, because without it the text is only on this screen
async function save(body: AnswerBody): Promise<AnswerReply | null> {
  for (let left = 2; left > 0; left--) {
    const response = await post(`${API}/odpowiedz`, body).catch(() => null);
    const saved = response?.ok ? ((await response.json().catch(() => null)) as AnswerReply | null) : null;
    if (saved) return saved;
  }
  return null;
}

export function programHost({ bridge, ai, refresh, openConnect, address, showError, showNote }: { bridge: AiBridge; ai: AiInfo; openConnect: () => void } & Pick<ChatHost, "refresh" | "address" | "showError" | "showNote">): ChatHost {
  async function answer({ conversationId, title, userMessageId, messageId, text, history }: QuestionReply, asked: Asked, isAgain: boolean, send: (event: ChatEvent) => void) {
    own.add(messageId);
    send({ t: "start", conversationId, title, userMessageId, messageId, used: 0, max: 0 });
    let steps = 0;
    let reads: string[] | null = null;
    const unsubscribe = bridge.onEvent((event) => {
      if (event.messageId !== messageId) return;
      if (event.t === "step") {
        // The reads before the next words are one line
        if (!reads) {
          reads = [];
          steps++;
        }
        const name = event.module && READ[event.module];
        if (name && !reads.includes(name)) reads.push(name);
        send({ t: "step", id: `step-${steps}`, text: stepText(event.tool, reads) });
      } else {
        reads = null;
        send(event.t === "delta" ? { t: "delta", text: event.text } : { t: "replace", text: event.text });
      }
    });
    // An answer without the files would look as if they had been read
    const isLost = isAgain && !kept && splitNames(text).names.length > 0;
    const end: AiEnd = asked.stopped || isLost ? { ok: false, reason: asked.stopped ? "stopped" : "failed", text: "" } : await bridge.ask({ ai: ai.key, messageId, text, history, ...(kept && { files: kept.files }) }).catch(() => ({ ok: false, reason: "failed", text: "" }) as const);
    unsubscribe();
    const reason = end.ok ? null : end.reason;
    if (reason === null || reason === "stopped") kept = null;
    const status = reason === null ? "done" : reason === "stopped" ? "stopped" : "error";
    const written = status === "stopped" ? cutText(end.text) : end.text;
    const saved = await save({ messageId, text: written, status });
    if (!saved) own.delete(messageId);
    const message: ChatMessage = saved?.message ?? { id: messageId, role: "assistant", status, text: written, sources: [], details: null, rating: null, createdAt: new Date().toISOString(), unsaved: true };
    send({ t: "ended", message: reason && reason !== "stopped" ? { ...message, trouble: reason } : message, changes: saved?.changes ?? [] });
  }

  return {
    home: PROGRAM_HOME,
    name: ai.name,
    async ask(question) {
      // The program answers one question at a time, and an earlier screen could have asked one
      const older = stopCurrent(bridge);
      let resolve!: () => void;
      const asked: Asked = { stopped: false, isOver: false, ended: new Promise<void>((r) => (resolve = r)) };
      const end = () => {
        asked.isOver = true;
        resolve();
      };
      current = asked;
      await older;
      const { kind, conversationId, text = "", greeted, about, files } = question as { kind: string; conversationId?: string; text?: string; greeted?: string; about?: AskAbout; files?: AiFile[] };
      let response: Response;
      let opened: QuestionReply;
      try {
        response = await post(API, kind === "new" ? { kind, ai: ai.key, text, conversationId, greeted, about } : { kind: "again", conversationId: conversationId! });
        // A refusal, or the sign-in page
        if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) {
          end();
          return response;
        }
        opened = (await response.json()) as QuestionReply;
        if (kind === "new") kept = files ? { conversationId: opened.conversationId, text: opened.text, files } : null;
        // Another window can have asked something else there since
        else if (kept?.conversationId !== opened.conversationId || kept.text !== opened.text) kept = null;
      } catch (error) {
        end();
        throw error;
      }
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          await answer(opened, asked, kind === "again", (event) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))).finally(end);
          controller.close();
        },
      });
      return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
    },
    offers: { keep: keepOffer, refuse: refuseOffer },
    stop: () => stopCurrent(bridge),
    refused(code) {
      if (code === "not-connected" || code === "not-adult") {
        openConnect();
        return null;
      }
      if (code === "signed-out") return "Sesja wygasła. Zaloguj się ponownie.";
      if (code === "off") return "Rozmowy z AI są teraz niedostępne. Spróbuj później.";
      return code === "too-long" ? "To pytanie jest za długie. Skróć je i wyślij jeszcze raz." : undefined;
    },
    async readConversation(id) {
      await stopping;
      const loaded = await read<ChatConversation>(`${API}/${id}`);
      return loaded && loaded !== "missing" ? ({ conversation: { id, ...settled(loaded.value) }, usage: NO_USAGE } satisfies LoadedChat) : loaded;
    },
    async readList() {
      const loaded = await read<ConversationSummary[]>(API);
      return loaded && loaded !== "missing" ? { conversations: loaded.value, serverNow: loaded.serverNow } : null;
    },
    actions: {
      ...actions,
      deleteConversation(id) {
        if (kept?.conversationId === id) kept = null;
        return actions.deleteConversation(id);
      },
    },
    showError,
    showNote,
    refresh,
    address,
  };
}
