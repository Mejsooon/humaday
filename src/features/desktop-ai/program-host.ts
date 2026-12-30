// The host of the chat in the desktop app: the server keeps the questions and answers, and the program of the person on
// this computer writes them. Questions, answers and data never go to the console.
import * as actions from "@/features/assistant/actions";
import type { ChatConversation, ChatEvent, ChatHost, ChatMessage, LoadedChat } from "@/features/assistant/chat-core";
import type { AssistantUsage, ConversationSummary } from "@/features/assistant/load-conversations";
import type { AiBridge, AiEnd } from "@/lib/desktop";
import type { AiInfo } from "./screens/ai-info";
import { PROGRAM_HEADER, type AnswerBody, type AnswerReply, type QuestionBody, type QuestionReply } from "./protocol";

export const PROGRAM_HOME = "/asystent";
export const CONNECT_HREF = "/asystent/polacz";
const API = "/api/program/rozmowy";
// The questions are counted by the plan of the person, not by the app
export const NO_USAGE: AssistantUsage = { question: 0, plan: 0, spent: 0, resetsOn: "2000-01-01" };

const READ: Record<string, string> = { calendar: "Kalendarz", projects: "Projekty", sport: "Sport", habits: "Nawyki i sen", money: "Wydatki", learn: "Naukę", travel: "Podróże", food: "Odżywianie" };
// "Czytam Kalendarz, Projekty i Sport"
function stepText(tool: string, reads: string[]): string {
  if (tool === "change" || tool === "act") return "Zmieniam plan";
  if (tool === "find_foods") return "Szukam produktów";
  if (reads.length === 0) return "Czytam Twoje dane";
  return `Czytam ${reads.length > 1 ? `${reads.slice(0, -1).join(", ")} i ${reads.at(-1)}` : reads[0]}`;
}

// A stopped text ends in the middle of a sentence
const cutText = (text: string) => text.trimEnd() && text.trimEnd().replace(/[,.]*$/, "…");

// This window writes the answers, so a pending one that it reads is not being written any more
export function settled(conversation: ChatConversation): ChatConversation {
  return { ...conversation, messages: conversation.messages.map((m) => (m.status === "pending" ? { ...m, status: "error" } : m)) };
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
  // The last question, on its way or being answered
  let current = { stopped: false };

  async function answer({ conversationId, title, userMessageId, messageId, text, history }: QuestionReply, asked: { stopped: boolean }, send: (event: ChatEvent) => void) {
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
    const end: AiEnd = asked.stopped ? { ok: false, reason: "stopped", text: "" } : await bridge.ask({ ai: ai.key, messageId, text, history }).catch(() => ({ ok: false, reason: "failed", text: "" }) as const);
    unsubscribe();
    const reason = end.ok ? null : end.reason;
    const status = reason === null ? "done" : reason === "stopped" ? "stopped" : "error";
    const written = status === "stopped" ? cutText(end.text) : end.text;
    const saved = await save({ messageId, text: written, status });
    const message: ChatMessage = saved?.message ?? { id: messageId, role: "assistant", status, text: written, sources: [], details: null, rating: null, createdAt: new Date().toISOString(), unsaved: true };
    send({ t: "ended", message: reason && reason !== "stopped" ? { ...message, trouble: reason } : message, changes: saved?.changes ?? [] });
  }

  return {
    home: PROGRAM_HOME,
    name: ai.name,
    async ask(question) {
      const asked = { stopped: false };
      current = asked;
      const { kind, conversationId, text = "", greeted } = question as { kind: string; conversationId?: string; text?: string; greeted?: true };
      const response = await post(API, kind === "new" ? { kind, ai: ai.key, text, conversationId, greeted } : { kind: "again", conversationId: conversationId! });
      // A refusal, or the sign-in page
      if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) return response;
      const opened = (await response.json()) as QuestionReply;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          await answer(opened, asked, (event) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)));
          controller.close();
        },
      });
      return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
    },
    stop() {
      current.stopped = true;
      void bridge.stop().catch(() => null);
    },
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
      const loaded = await read<ChatConversation>(`${API}/${id}`);
      return loaded && loaded !== "missing" ? ({ conversation: { id, ...settled(loaded.value) }, usage: NO_USAGE } satisfies LoadedChat) : loaded;
    },
    async readList() {
      const loaded = await read<ConversationSummary[]>(API);
      return loaded && loaded !== "missing" ? { conversations: loaded.value, serverNow: loaded.serverNow } : null;
    },
    actions,
    showError,
    showNote,
    refresh,
    address,
  };
}
