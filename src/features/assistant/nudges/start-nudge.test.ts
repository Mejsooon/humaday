// The conversation of a nudge through the real reads and writes; only the model and the reservation are made up
import { beforeEach, expect, it, vi } from "vitest";

const { askModel, reserveNudge } = vi.hoisted(() => ({ askModel: vi.fn(), reserveNudge: vi.fn() }));
vi.mock("../returns/write-return", () => ({ askModel }));
vi.mock("../requests", () => ({ reserveNudge }));
vi.mock("../simple/is-on", () => ({ isAssistantOn: () => true }));

import { planDb, uid, USER } from "../changes/test-plan";
import { openConversationOf } from "./start-nudge";

const ID = uid("nudge");
const GOAL = uid("goal");
let db: ReturnType<typeof planDb>;
let later: (() => Promise<void>)[];
const open = () => openConversationOf(db.client as never, USER, ID, (work) => void later.push(work));
const finish = async () => {
  for (const work of later.splice(0)) await work();
};
const missed = { kind: "missed", title: "Interwały", times: 3, blockId: "b", reasons: ["tired"] };
const nudge = (topic: string, facts: object) => ({ id: ID, user_id: USER, topic, for_date: "2026-11-17", facts, is_health: false, opened_at: null, created_at: "2026-11-17T17:00:00Z" });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  later = [];
  // The primary keys of the two tables
  db = planDb({
    before: ({ table, op, values }) => {
      if (op !== "insert" || !["assistant_conversations", "assistant_messages"].includes(table)) return;
      const row = values as unknown as Record<string, unknown>;
      row.sources ??= [];
      if (db.tables[table].some((r) => r.id === row.id)) return "23505";
      row.created_at ??= new Date().toISOString();
    },
  });
  Object.assign(db.tables.assistant_settings[0], { returns_on: true, memory_on: true });
  Object.assign(db.tables, { assistant_conversations: [], assistant_memories: [], assistant_returns: [], assistant_nudges: [nudge("block:b", missed)] });
  reserveNudge.mockReset().mockResolvedValue({ ok: true, id: "r" });
  askModel.mockReset().mockResolvedValue({ text: "Interwały nie wyszły 3 razy.", sources: ["calendar"], counts: [], goals: [{ id: GOAL, text: "Start na 10 km" }] });
});

it("two windows at once make one conversation, one message and one cost", async () => {
  const [a, b] = await Promise.all([open(), open()]);
  for (const conversation of [a, b]) expect(conversation).toMatchObject({ id: ID, title: "Interwały", messages: [{ id: ID, status: "pending" }] });
  expect(later).toHaveLength(1);
  await finish();
  expect(await open()).toMatchObject({ messages: [{ status: "done", text: "Interwały nie wyszły 3 razy.", details: { self: true, ask: { options: ["Inna pora", "Krócej albo rzadziej", "Zostaw, jak jest"] }, goals: [{ id: GOAL }] } }] });
  expect(later).toHaveLength(0);
  expect(askModel).toHaveBeenCalledTimes(1);
  expect(askModel.mock.calls[0][1]).toContain("podane powody: ");
});

it("a conversation that was left without its mark gets it on the next opening", async () => {
  await open();
  db.tables.assistant_nudges[0].opened_at = null;
  db.tables.assistant_messages = [];
  await open();
  expect(db.tables.assistant_nudges[0].opened_at).not.toBeNull();
});

it("a used up limit and a failed model give the ready sentence with a question", async () => {
  for (const fail of [() => reserveNudge.mockResolvedValue({ ok: false, reason: "cost" }), () => askModel.mockRejectedValue(new Error("x")), () => askModel.mockResolvedValue(null)]) {
    db.tables.assistant_conversations = [];
    db.tables.assistant_messages = [];
    db.tables.assistant_nudges[0].opened_at = null;
    fail();
    await open();
    await finish();
    expect(await open()).toMatchObject({ messages: [{ status: "done", text: expect.stringContaining("nie wyszło 3 razy"), details: { ask: { title: "Co zmienić?" } } }] });
  }
});

it("a message that was cut off gets the ready sentence", async () => {
  await open();
  later = [];
  db.tables.assistant_messages[0].created_at = "2026-01-01T10:00:00Z";
  expect(await open()).toMatchObject({ messages: [{ status: "done", text: expect.stringContaining("nie wyszło 3 razy") }] });
});

it("nothing opens when it is switched off, of a foreign account, or after it was deleted", async () => {
  const settings = db.tables.assistant_settings[0];
  for (const off of [{ returns_on: false }, { consented_at: null }, { read_modules: ["sport"] }]) {
    const before = { ...settings };
    Object.assign(settings, off);
    expect(await open()).toBeNull();
    Object.assign(settings, before);
  }
  db.tables.assistant_nudges[0].user_id = uid("other");
  expect(await open()).toBeNull();
  db.tables.assistant_nudges[0].user_id = USER;
  await open();
  db.tables.assistant_conversations = [];
  db.tables.assistant_messages = [];
  expect(await open()).toBeNull();
  expect(db.tables.assistant_conversations).toEqual([]);
});

it("a goal that was forgotten, or a memory that is switched off, opens nothing", async () => {
  db.tables.assistant_nudges = [nudge(`goal:${GOAL}`, { kind: "deadline", title: "Start na 10 km", goalId: GOAL, days: 12 })];
  expect(await open()).toBeNull();
  db.tables.assistant_memories = [{ id: GOAL, user_id: USER, kind: "goal", text: "Start na 10 km", area: "habits", created_at: "2026-11-01T10:00:00Z" }];
  db.tables.assistant_settings[0].memory_on = false;
  expect(await open()).toBeNull();
  db.tables.assistant_settings[0].memory_on = true;
  expect(await open()).toMatchObject({ id: ID });
});

it("training that stopped with an injury is never answered with more training", async () => {
  db.tables.assistant_nudges = [nudge("block:b", { ...missed, reasons: ["injury"] })];
  reserveNudge.mockResolvedValue({ ok: false, reason: "cost" });
  await open();
  await finish();
  expect(await open()).toMatchObject({ messages: [{ details: { ask: { options: ["Zrób przerwę", "Zostaw, jak jest"] } } }] });
});
