import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { actionNames, mayAct } from "@/features/assistant/app-actions";
import { countDone, loadRow, insertRow, loadUnfinished, type ChangeRow } from "@/features/assistant/changes/change-store";
import { countOf } from "@/features/assistant/changes/cards";
import { runApply, settle } from "@/features/assistant/changes/execute";
import { moduleOf, type ResolvedOp } from "@/features/assistant/changes/operations";
import { withClashes } from "@/features/assistant/changes/prepare";
import type { TargetList } from "@/features/assistant/changes/targets";
import type { SourceKey } from "@/features/assistant/sources";
import { MAX_AT_ONCE } from "@/features/assistant/simple/change";
import { actionsSchema, changesInput, simpleTools, type MadeChange, type SimpleDeps } from "@/features/assistant/simple/tools";
import { MONTHLY_CHANGES } from "@/features/plan/limits";
import { APP_NAME } from "@/lib/brand";
import { runAsApp } from "@/lib/supabase/app-client";
import type { Reach } from "./connection";
import type { ProgramRules } from "./program-rules";
import { returnChange, takeChange, takeRead } from "./usage";

// The person agrees to what the plan looks like now, not to what it will be in the evening
const PREPARED_MS = 60 * 60_000;
const NOTHING = "Nic się nie zmieniło.";
const LIMITS = {
  closed: `Konto w ${APP_NAME} jest zamknięte. ${NOTHING}`,
  day: `Dzisiejszy limit zmian się skończył. ${NOTHING} Spróbuj jutro.`,
  ended: `Ta odpowiedź została już zakończona. ${NOTHING}`,
  month: `Limit ${MONTHLY_CHANGES} zmian na miesiąc w planie Free się skończył. ${NOTHING} Zmianę można zrobić samemu w ${APP_NAME}.`,
};
// closed: in the desktop app also after the person has disconnected it
const PROGRAM_LIMITS = { ...LIMITS, closed: `Ta osoba zakończyła połączenie z programem albo zamknęła konto. ${NOTHING}` };
const TOO_MANY = `Dzisiejszy limit wywołań się skończył. ${NOTHING} Spróbuj jutro.`;
const FAILED = "Nie udało się sprawdzić, czy zmiana weszła. Przeczytaj ten moduł, zanim spróbujesz jeszcze raz.";
const GONE = `Nie ma takiej przygotowanej zmiany. ${NOTHING} Przygotuj ją jeszcze raz.`;

// The rule in the instructions gets lost under Polish data, so it also comes last, after every result
export const LANGUAGE_NOTE = { type: "text" as const, text: "Reply in the language of the person's last message, also when it is short: 'lunch $12' and 'yes' are English, 'obiad 45 zł' and 'tak' are Polish. The language of this result and of earlier replies does not matter." };

// The tools of the AI SDK take these from a model run, and ours do not use them
export const OPTIONS = { toolCallId: "mcp", messages: [], context: {} } as never;

// Fields of the actions with several separate things in one
const LISTS = ["tasks", "titles", "points", "packing", "add", "packed", "not_packed", "ids", "products", "foods", "milestones", "terms", "add_lessons", "rename_lessons"];
const countThings = (actions: { input: Record<string, unknown> }[]) =>
  actions.reduce((sum, { input }) => sum + Math.max(1, LISTS.reduce((n, key) => n + (Array.isArray(input[key]) ? input[key].length : 0), 0)), 0);

type Answer = { text: string; isError?: boolean };
const refused = (text: string): Answer => ({ text, isError: true });
const rowsText = ({ card }: Pick<ChangeRow, "card"> | MadeChange) => (card.type === "change" ? card.rows : []).map((row) => row.filter(Boolean).join(" → ")).join("; ");

// rules: of the desktop app. used: what the planning has read so far.
export function addChangeTools(server: McpServer, connection: Reach, makeDeps: () => Promise<Omit<SimpleDeps, "apply">>, rules?: ProgramRules & { used: SourceKey[] }) {
  const { id: connectionId, changer, userId, sources, changeModules } = connection;
  // The person clicks the card of the conversation, so the desktop app has no confirm
  const waits = rules ? "czeka na kliknięcie tej osoby" : "czeka na confirm";
  const limits = rules ? PROGRAM_LIMITS : LIMITS;

  // One request for a change. It counts only when something has changed.
  async function carryOut(getRow: () => Promise<ChangeRow>): Promise<Answer> {
    const taken = rules ? await rules.take("change") : await takeChange(userId);
    if (!taken.ok) return refused(limits[taken.reason]);
    let row: ChangeRow | null = null;
    try {
      const outcome = await runApply(changer, userId, await getRow(), sources);
      row = outcome.row;
      return outcome.ok ? { text: `Zrobione: ${rowsText(row)}. Można to cofnąć w ${APP_NAME} przez 30 dni.` } : refused(outcome.message ?? FAILED);
    } finally {
      // "applying": nobody knows yet, so it counts
      if (!row || !(row.applied_at || row.state === "applying")) await (rules ? rules.returnChange(taken.day) : returnChange(userId, taken.day));
    }
  }

  const store = (change: MadeChange, { busy }: Pick<TargetList, "busy">) =>
    insertRow(changer, userId, { kind: "request", card: { ...change.card, text: "" }, ops: withClashes(busy)(change.ops), conversation_id: rules?.conversationId ?? null, message_id: rules?.messageId ?? null, connection_id: connectionId });

  // A killed function can leave a change half done, and here no card on a screen would finish it
  async function finishOld() {
    for (const row of await loadUnfinished(changer, userId))
      // One that cannot be judged now must not stop every later change
      await settle(changer, userId, row).catch((error: unknown) => console.error("MCP change not settled", (error as Error)?.name));
  }

  const run = async (name: string, work: () => Promise<Answer>) => {
    let answer: Answer;
    try {
      const taken = rules ? await rules.take("read") : { ok: await takeRead(userId), reason: "day" as const };
      answer = taken.ok
        ? await runAsApp(changer, async () => {
            await finishOld();
            return work();
          })
        : refused(taken.reason === "day" ? TOO_MANY : limits[taken.reason]);
    } catch (error) {
      // Without the message, which can hold the person's data
      console.error("MCP tool failed", name, (error as Error)?.name);
      answer = refused(FAILED);
    }
    // The shared tools talk about the settings of our own assistant
    return { content: [{ type: "text" as const, text: answer.text.replaceAll("w Ustawieniach asystenta", "dla tej aplikacji") }, LANGUAGE_NOTE], isError: answer.isError ?? false };
  };

  // Plans with a client that cannot write, then does it or only describes it
  const plan = async (work: (tools: ReturnType<typeof simpleTools>) => Promise<string>, isMany = false): Promise<Answer> => {
    const deps = await makeDeps();
    let answer: Answer | null = null;
    const text = await work(
      simpleTools({
        ...deps,
        apply: async (change) => {
          // Before anything is saved: the answer has to say whose data its card names, or a withdrawn consent would miss it
          const own = change.ops.flatMap((op): SourceKey[] => [moduleOf(op), ...(op.kind === "app" && !mayAct(op.action, []) ? ["sleep" as const] : [])]);
          if (rules && !(await rules.note([...rules.used, ...own]))) return (answer = refused(LIMITS.ended)).text;
          // Actions carry no time to check against the plan
          const list = change.ops.some((op) => op.kind !== "app") ? await deps.targets() : { busy: [] };
          // A big change split into small calls is still a big one
          const isSplit = rules !== undefined && !change.needsClick && !isMany && countOf(change.card) + (await countDone(changer, userId, rules.messageId)) > MAX_AT_ONCE;
          if (change.needsClick || isMany || isSplit) {
            const row = await store(change, list);
            const next = rules
              ? "Ta osoba ma teraz pod odpowiedzią kartę z przyciskiem i sama zdecyduje. Powiedz jej dokładnie, co się zmieni po kliknięciu. Ty nie możesz tego zatwierdzić."
              : `Powiedz tej osobie dokładnie, co się zmieni, i zapytaj, czy to zrobić. Dopiero gdy się zgodzi, wywołaj confirm z numerem ${row.id}. Numer działa przez godzinę.`;
            answer = { text: `Nic się jeszcze nie zmieniło. ${change.card.openTitle} ${rowsText(change)}.\n${next}` };
          } else answer = await carryOut(() => store(change, list));
          return answer.text;
        },
      }),
    );
    // A refusal can name what stands in the way
    if (!answer && rules && !(await rules.note(rules.used))) return refused(LIMITS.ended);
    return answer ?? refused(text);
  };

  const WRITES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  server.registerTool(
    "change",
    {
      title: "Zmienia plan",
      description: `Przesuwa, skraca, dodaje i usuwa pojedyncze bloki w kalendarzu i pilnuje, żeby nic się nie nakładało. Tak samo przesuwa treningi, odhacza nawyki oraz dodaje i kończy zadania projektów. Rzecz wskazuje się numerem z wyniku read, więc najpierw przeczytaj moduł. Wszystkie zmiany z jednej prośby podaj naraz. Usunięcie i więcej niż ${MAX_AT_ONCE} zmian tylko się przygotowuje i ${waits}, reszta dzieje się od razu. Wszystko inne, także listę zadań w bloku, robi act.`,
      inputSchema: changesInput,
      annotations: WRITES,
    },
    (input) => run("change", () => plan((tools) => tools.change.execute!(input, OPTIONS) as Promise<string>)),
  );
  server.registerTool(
    "act",
    {
      title: "Wykonuje akcję aplikacji",
      description: `Wykonuje akcję aplikacji: wpisuje wyniki i serie treningu, dodaje, zmienia i usuwa rzeczy w module. Pola akcji są na końcu wyniku read danego modułu, więc najpierw go przeczytaj. Wszystkie akcje z jednej prośby podaj naraz, w kolejności wykonania. Usunięcie i więcej niż ${MAX_AT_ONCE} rzeczy naraz, także w jednej akcji, tylko się przygotowuje i ${waits}.\nAkcje:\n${actionNames(changeModules)}`,
      inputSchema: actionsSchema,
      annotations: WRITES,
    },
    (input) => run("act", () => plan((tools) => tools.act.execute!(input, OPTIONS) as Promise<string>, countThings(input.actions) > MAX_AT_ONCE)),
  );
  if (rules) return;
  server.registerTool(
    "confirm",
    {
      title: "Wykonuje przygotowaną zmianę",
      description: "Wykonuje zmianę, którą change albo act tylko przygotowało, na przykład usunięcie. Użyj dopiero wtedy, gdy ta osoba zobaczyła, co się zmieni, i wprost się zgodziła. Nie wywołuj od razu po change albo act.",
      inputSchema: z.object({ id: z.uuid().describe("Numer z wyniku change albo act") }),
      annotations: { ...WRITES, destructiveHint: true },
    },
    ({ id }) =>
      run("confirm", async () => {
        const row = await loadRow(changer, userId, id);
        if (row?.connection_id !== connectionId || row.kind !== "request") return refused(GONE);
        // The person can have switched a module off or taken the health consent back since then
        if (!(row.ops as ResolvedOp[]).every((op) => changeModules.includes(moduleOf(op)) && (op.kind !== "app" || mayAct(op.action, sources)))) return refused(`Zmiany w tym module są wyłączone dla tej aplikacji. ${NOTHING}`);
        if (row.state === "applied") return { text: `Ta zmiana jest już zrobiona: ${rowsText(row)}.` };
        if (row.state !== "open" || Date.now() - Date.parse(row.created_at) > PREPARED_MS) return refused(GONE);
        return carryOut(async () => row);
      }),
  );
}
