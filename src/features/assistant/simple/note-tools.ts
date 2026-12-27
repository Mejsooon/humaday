// Agreements, memory and missing data. The tools only collect; storeNotes writes it down once the answer is saved, so a
// stopped or deleted answer notes nothing.
import type { SupabaseClient } from "@supabase/supabase-js";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import type { IsoDate } from "@/components/controls/calendar-math";
import { isoDateSchema } from "@/features/calendar/schemas";
import { addDays } from "@/features/calendar/view-range";
import { shortDay } from "@/features/sport/week-model";
import type { Database } from "@/types/database";
import { loadAccess, type Access } from "../access";
import { oneLine } from "../context/facts";
import { errorText } from "../error-text";
import { loadGoalLinks } from "../memory/goal-links";
import { goalTools, type UsedGoal } from "../memory/goal-tools";
import { AREA_KEYS, GOAL_AREAS, isForModel, looksSecret, MAX_GOALS, MEMORY_KINDS } from "../memory/goals";
import { deleteMemories, keepMemory, loadModelMemories, MAX_MEMORIES, MAX_MEMORY_CHARS, memoryLines, memoryNumber, storeMemories, type KeptMemory, type MemoryView, type NewMemory } from "../memory/memory-store";
import { isSaid, quoteIsIn, sentenceOf } from "../memory/quote";
import { isEnough, measureNeeds, NEED_SOURCES, type Need, type NeedKey } from "../returns/missing-data";
import { dropReturn, isReturnDate, loadAgreement, MAX_RETURN_CHARS, MAX_RETURN_DAYS, storeReturn, type ReturnView } from "../returns/return-store";
import { SOURCES, type SourceKey } from "../sources";

type Db = SupabaseClient<Database>;

// said: the own sentence of the person behind the text, null when it is too long to keep
export type Notes = { remember: (NewMemory & { said: string | null })[]; keep: KeptMemory[]; forget: string[]; goals: UsedGoal[]; agreement: { text: string; dueOn: IsoDate } | null; isCancelled: boolean; need: Need | null };
type NoteDeps = {
  notes: Notes;
  // The message that is being answered
  question: string;
  today: IsoDate;
  memoryOn: boolean;
  returnsOn: boolean;
  // Something from the web is in front of the model, and it could be behind the call
  isFromWeb: () => boolean;
  // In the order of their numbers. room: how many more things, and goals among them, there is a place for
  memories: MemoryView[];
  room: { all: number; goals: number };
  // false = switched off in the settings
  mayRead: (source: SourceKey) => Promise<boolean>;
  // Marks the module as a source of the answer, so a goal said back is not sent again after the module is switched off
  mayUse: (source: SourceKey) => boolean;
  measure: (needs: NeedKey[]) => Promise<Need>;
};

const NOT_AFTER_WEB = "Nic się nie zmieniło: w tej rozmowie był przeszukiwany internet, więc ta osoba musi zrobić to sama";
const NO_SECRETS = "Nie zapamiętane: to wygląda na hasło, numer karty albo klucz, a takich rzeczy tu nie zapisujemy. Powiedz o tym.";
const LATER = "Zapisze się razem z Twoją odpowiedzią, więc pisz o tym jak o zrobionym.";

export function noteTools({ notes, question, today, memoryOn, returnsOn, isFromWeb, memories, room, mayRead, mayUse, measure }: NoteDeps): ToolSet {
  // The number can be written in words ("4,5 tys."), so then it is only left to the person to see
  const amountIsSaid = (amount: number) => question.replace(/[^\d]/g, "").includes(String(Math.trunc(amount))) || /tys|tysi/i.test(question);
  // Of every call in this answer, because there is one card
  const asked = new Set<NeedKey>();
  return {
    ...(memoryOn && {
      remember: tool({
        description: "Zapamiętuje na przyszłe rozmowy jedną trwałą rzecz, którą ta osoba mówi o sobie w wiadomości, na którą odpowiadasz.",
        inputSchema: z.object({
          text: z.string().max(MAX_MEMORY_CHARS).describe("krótko, w trzeciej osobie; cel jako sama nazwa, np. „Start na 10 km”"),
          quote: z.string().max(500).describe("dosłowny fragment tej wiadomości, co najmniej 3 słowa albo cała wiadomość"),
          kind: z.enum(MEMORY_KINDS).default("plain").describe("goal: co chce osiągnąć; difficulty: co przeszkadza; preference: co woli; mood: jak się teraz czuje; plain: reszta"),
          reason: z.string().max(MAX_MEMORY_CHARS).optional().describe("tylko przy goal: po co, dosłownie słowami tej osoby z tej wiadomości"),
          area: z.enum(AREA_KEYS).optional().describe("tylko przy goal"),
          target_on: isoDateSchema.optional().describe("tylko przy goal, gdy podała termin"),
          target_amount: z.number().positive().max(100_000_000).optional().describe("tylko przy goal z obszaru money, gdy podała kwotę w zł"),
        }),
        execute: async ({ text, quote, kind, reason, area, target_on, target_amount }) => {
          const line = oneLine(text);
          if (!line || !quoteIsIn(quote, question)) return "Nie zapamiętane. Fragment musi stać dosłownie w wiadomości, na którą odpowiadasz.";
          const sentence = oneLine(sentenceOf(quote, question) ?? "");
          const said = sentence && [...sentence].length <= MAX_MEMORY_CHARS ? sentence : null;
          if (isFromWeb() && !said) return `Nie zapamiętane: po przeszukaniu internetu zapisuje się tylko jedno całe zdanie tej osoby, do ${MAX_MEMORY_CHARS} znaków.`;
          const why = oneLine(reason ?? "") || null;
          if (looksSecret(line) || looksSecret(sentence) || looksSecret(why ?? "")) return NO_SECRETS;
          const isGoal = kind === "goal";
          if (isGoal && why && !isSaid(why, question)) return "Nie zapamiętane. Powód musi stać dosłownie w tej wiadomości. Zapisz cel bez powodu albo o niego zapytaj.";
          if (isGoal && target_amount && !amountIsSaid(target_amount)) return "Nie zapamiętane. Tej kwoty nie ma w wiadomości. Zapisz cel bez kwoty albo o nią zapytaj.";
          const accepted = `Przyjęte: ${line}. ${LATER}`;
          if (notes.remember.some((r) => r.text === line)) return accepted;
          if (notes.remember.length - notes.forget.length >= room.all) return `Nie zapamiętane: pamięć jest pełna (${MAX_MEMORIES} rzeczy). Powiedz o tym i zapytaj, co można zapomnieć.`;
          const goalsGone = memories.filter((m) => m.kind === "goal" && notes.forget.includes(m.id)).length;
          if (isGoal && notes.remember.filter((r) => r.kind === "goal").length - goalsGone >= room.goals) return `Nie zapamiętane: jest już ${MAX_GOALS} celów. Powiedz o tym i zapytaj, który można zapomnieć.`;
          if (isGoal && area) mayUse(GOAL_AREAS[area].source);
          notes.remember.push({ text: line, said, kind, ...(isGoal && { reason: why, area: area ?? null, targetOn: target_on ?? null, targetAmount: area === "money" ? (target_amount ?? null) : null }) });
          return accepted;
        },
      }),
      keep_memory: tool({
        description: "Potwierdza zapamiętaną rzecz, gdy ta osoba mówi, że to nadal prawda, albo poprawia cel z listy: nazwę, powód, termin lub kwotę, które właśnie podała. Reszta celu zostaje. Po użyciu powiedz krótko, co jest zapisane.",
        inputSchema: z.object({
          id: z.string().max(10).describe("numer z listy, np. M2"),
          quote: z.string().max(500).describe("dosłowny fragment tej wiadomości, co najmniej 3 słowa albo cała wiadomość"),
          text: z.string().max(MAX_MEMORY_CHARS).optional().describe("nowa nazwa celu, gdy ta osoba go zmienia, np. „Półmaraton”"),
          reason: z.string().max(MAX_MEMORY_CHARS).optional().describe("powód celu, dosłownie z tej wiadomości"),
          target_on: isoDateSchema.optional(),
          target_amount: z.number().positive().max(100_000_000).optional(),
        }),
        execute: async ({ id, quote, text, reason, target_on, target_amount }) => {
          if (isFromWeb()) return `${NOT_AFTER_WEB} w Ustawieniach asystenta.`;
          const memory = memories.find((_, i) => memoryNumber(i) === id);
          if (!memory) return "Nic się nie zmieniło: nie ma takiego numeru na liście.";
          if (!quoteIsIn(quote, question)) return "Nic się nie zmieniło. Fragment musi stać dosłownie w wiadomości, na którą odpowiadasz.";
          const line = oneLine(text ?? "") || null;
          const why = oneLine(reason ?? "") || null;
          const isGoal = memory.kind === "goal";
          if (!isGoal && (line || why || target_on || target_amount)) return "Nic się nie zmieniło: tak poprawia się tylko cel. Inną rzecz zapomnij i zapamiętaj nową.";
          if (why && !isSaid(why, question)) return "Nic się nie zmieniło. Powód musi stać dosłownie w tej wiadomości.";
          if (looksSecret(line ?? "") || looksSecret(why ?? "")) return NO_SECRETS;
          if (target_amount && (memory.area !== "money" || !amountIsSaid(target_amount))) return "Nic się nie zmieniło: kwota musi stać w wiadomości, a cel być z obszaru Pieniądze.";
          notes.keep = [...notes.keep.filter((k) => k.id !== memory.id), { id: memory.id, ...(line && { text: line }), ...(why && { reason: why }), ...(target_on && { targetOn: target_on }), ...(target_amount && { targetAmount: target_amount }) }];
          if (memory.area) mayUse(GOAL_AREAS[memory.area].source);
          return `Przyjęte. ${LATER}`;
        },
      }),
      forget: tool({
        description: "Zapomina jedną zapamiętaną rzecz, gdy ta osoba o to prosi albo gdy to już nieprawda. Żeby poprawić rzecz, zapomnij ją i zapamiętaj nową, ale cel poprawiaj przez keep_memory, bo inaczej straci powiązanie i oznaczenie „najważniejszy”.",
        inputSchema: z.object({ id: z.string().max(10).describe("numer z listy zapamiętanych, np. M2") }),
        execute: async ({ id }) => {
          if (isFromWeb()) return `${NOT_AFTER_WEB} w Ustawieniach asystenta.`;
          const memory = memories.find((_, i) => memoryNumber(i) === id);
          if (!memory) return "Nic nie zapomniane: nie ma takiego numeru na liście zapamiętanych.";
          if (!notes.forget.includes(memory.id)) notes.forget.push(memory.id);
          return `Przyjęte: zapomniane. ${LATER}`;
        },
      }),
    }),
    ...(returnsOn && {
      set_return: tool({
        description: "Zapisuje ustalenie z tej rozmowy i dzień, w którym do niego wrócisz i sprawdzisz w danych, jak poszło. Rozmowa ma jedno ustalenie: nowe zastępuje poprzednie.",
        inputSchema: z.object({ text: z.string().max(MAX_RETURN_CHARS).describe("co zostało ustalone, np. „kładziesz się przed 23 w dni biegania”"), date: isoDateSchema.describe("RRRR-MM-DD") }),
        execute: async ({ text, date }) => {
          const line = oneLine(text);
          if (!line) return "Nic nie zapisane: brakuje treści ustalenia.";
          if (!isReturnDate(date, today)) return `Nic nie zapisane: data musi być od ${addDays(today, 1)} do ${addDays(today, MAX_RETURN_DAYS)}.`;
          notes.agreement = { text: line, dueOn: date };
          return `Przyjęte: ${line}, powrót ${shortDay(date)}. ${LATER}`;
        },
      }),
      missing_data: tool({
        description: "Sprawdza, czy jest dość danych do wniosku o śnie (nights) albo o wykonaniu planu i porach dnia (blocks). Gdy brakuje, pod odpowiedzią pojawi się karta z postępem i przyciskiem „Daj znać, gdy się uzbiera”. Użyj, zanim odpowiesz na pytanie o taką zależność.",
        inputSchema: z.object({ needs: z.array(z.enum(["nights", "blocks"])).min(1).max(2) }),
        execute: async ({ needs }) => {
          const off: string[] = [];
          for (const key of needs) if (!(await mayRead(NEED_SOURCES[key]))) off.push(SOURCES[NEED_SOURCES[key]].short);
          if (off.length > 0) return `${off.join(", ")}: wyłączone w Ustawieniach asystenta.`;
          for (const key of needs) asked.add(key);
          const keys = [...asked];
          const need = await measure(keys);
          // A call that came meanwhile measures more, so its result is the one that counts
          if (keys.length === asked.size) notes.need = isEnough(need) ? null : need;
          if (isEnough(need)) return "Danych wystarczy. Przeczytaj je i odpowiedz.";
          const rows = need.rows.map((r) => `${r.key === "nights" ? "noce" : "zrobione bloki"}: ${r.have} z ${r.need}`).join(", ");
          return `Za mało danych do wniosku (${rows}). ${need.expectedOn ? `W tym tempie uzbiera się do ${shortDay(need.expectedOn)}.` : "W tym tempie jeszcze się nie uzbiera."} Liczby i datę pokazuje karta pod odpowiedzią, więc ich nie przepisuj. Powiedz wprost, że jeszcze tego nie wiadomo.`;
        },
      }),
    }),
    cancel_return: tool({
      description: "Kasuje powrót do tej rozmowy, gdy ta osoba nie chce o czymś rozmawiać albo nie chce, żeby do tego wracać.",
      inputSchema: z.object({}),
      execute: async () => {
        if (isFromWeb()) return `${NOT_AFTER_WEB}: przy dacie powrotu w tej rozmowie wybiera „Nie wracaj do tego”.`;
        notes.agreement = null;
        notes.isCancelled = true;
        return `Przyjęte: do tego tematu nie będzie powrotu. ${LATER}`;
      },
    }),
  };
}

// What was really stored. droppedReturns: the return that was open before is not any more, so apply it before `returns`
export type StoredNotes = { returns?: ReturnView[]; memories?: MemoryView[]; forgotten?: string[]; droppedReturns?: true };

// sources: what the answer was made from, so also the agreement. isFromWeb: it had a page from the web in front of it
type Answer = { conversationId: string; messageId: string; sources: SourceKey[]; isFromWeb: boolean };

// Never throws: the answer is there already, and a note that failed is only left out
export async function storeNotes(supabase: Db, userId: string, { remember, keep, forget, agreement, isCancelled }: Notes, at: Answer): Promise<StoredNotes> {
  const stored: StoredNotes = {};
  const attempt = async (store: () => Promise<void>) => {
    try {
      await store();
    } catch (error) {
      console.error("Assistant: note not stored", errorText(error));
    }
  };
  // A switch turned off while the answer was being made counts. When that cannot be read, nothing new is kept.
  let access: Pick<Access, "memoryOn" | "returnsOn"> = { memoryOn: false, returnsOn: false };
  if (remember.length > 0 || keep.length > 0 || agreement) await attempt(async () => void (access = await loadAccess(supabase, userId)));
  // The model could have written the text on the order of a page, but this is what the person has really said
  const items = new Map<string, NewMemory>();
  for (const { said, ...item } of remember) {
    const kept = at.isFromWeb ? (said ? { text: said, kind: item.kind } : null) : item;
    if (kept && !items.has(kept.text)) items.set(kept.text, kept);
  }
  if (items.size > 0 && access.memoryOn) await attempt(async () => void (stored.memories = await storeMemories(supabase, userId, [...items.values()], at)));
  if (access.memoryOn && !at.isFromWeb) for (const kept of keep) if (!forget.includes(kept.id)) await attempt(() => keepMemory(supabase, userId, kept));
  // Afterwards, because a corrected memory must not be lost for one that is not there
  if (forget.length > 0 && !at.isFromWeb && (items.size === 0 || stored.memories)) await attempt(async () => {
    await deleteMemories(supabase, userId, forget);
    stored.forgotten = forget;
  });
  if (isCancelled && !at.isFromWeb) await attempt(async () => {
    if (await dropReturn(supabase, userId, at.conversationId)) stored.droppedReturns = true;
  });
  if (agreement && access.returnsOn) await attempt(async () => {
    const { stored: view, hasReplaced } = await storeReturn(supabase, userId, { conversation_id: at.conversationId, message_id: at.messageId, kind: "agreement", text: agreement.text, sources: at.sources, due_on: agreement.dueOn });
    stored.returns = [view];
    if (hasReplaced) stored.droppedReturns = true;
  });
  return stored;
}

type Input = { supabase: Db; userId: string; conversationId: string; question: string; today: IsoDate; access: Pick<Access, "memoryOn" | "returnsOn" | "sources">; mayRead: NoteDeps["mayRead"]; mayUse: (source: SourceKey) => boolean; isFromWeb: NoteDeps["isFromWeb"] };

// The notes of one answer. header: what the model is told about the earlier ones, sources: what that was made from. Throws on a read error.
export async function startNotes({ supabase, userId, conversationId, question, today, access: { memoryOn, returnsOn, sources }, mayRead, mayUse, isFromWeb }: Input) {
  const [stored, agreement] = await Promise.all([memoryOn ? loadModelMemories(supabase, userId) : [], loadAgreement(supabase, userId, conversationId, sources)]);
  const memories = stored.filter((memory) => isForModel(memory, sources, today));
  const room = { all: MAX_MEMORIES - stored.length, goals: MAX_GOALS - stored.filter((memory) => memory.kind === "goal").length };
  const notes: Notes = { remember: [], keep: [], forget: [], goals: [], agreement: null, isCancelled: false, need: null };
  return {
    header: [...memoryLines(memories, today), ...agreement.lines],
    sources: agreement.sources,
    tools: {
      ...goalTools({ memories, used: notes.goals, today, mayUse, links: (goals) => loadGoalLinks(supabase, userId, goals, today) }),
      ...noteTools({ notes, question, today, memoryOn, returnsOn, isFromWeb, memories, room, mayRead, mayUse, measure: (needs) => measureNeeds(supabase, userId, needs, today) }),
    },
    notes,
  };
}
