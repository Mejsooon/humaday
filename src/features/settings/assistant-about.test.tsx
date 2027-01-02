import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ addMemory: vi.fn(), editMemory: vi.fn(), forgetMemory: vi.fn(), forgetMemories: vi.fn(), restoreMemories: vi.fn(), saveMemoryUse: vi.fn(), saveTone: vi.fn() }));
vi.mock("@/features/assistant/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/ustawienia/asystent" }));

import type { MemoryView } from "@/features/assistant/memory/memory-store";
import { AssistantAbout, type AboutSettings } from "./assistant-about";

const thing = (id: string, text: string, o: Partial<MemoryView> = {}): MemoryView => ({ id, text, messageId: null, conversationId: null, conversationTitle: null, createdAt: "2026-11-17T10:00:00Z", kind: "difficulty", origin: "onboarding", ...o });
const items = [thing("a", "Szybko tracę zapał"), thing("b", "Regularnie trenować", { kind: "goal", area: "sport" })];
const show = (memory: AboutSettings["memory"] = null) => render(<AssistantAbout tone="friend" memory={memory} clock={{ timezone: "Europe/Warsaw", today: "2026-11-17" }} canConnect />);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  for (const action of Object.values(actions)) action.mockResolvedValue({ ok: true });
});

it("a picked tone is saved, and a failed save goes back", async () => {
  show();
  await userEvent.click(screen.getByRole("radio", { name: "Coach" }));
  await vi.waitFor(() => expect(actions.saveTone).toHaveBeenCalledExactlyOnceWith("coach"));
  actions.saveTone.mockResolvedValue({ ok: false, message: "Nie udało się zapisać." });
  await userEvent.click(screen.getByRole("radio", { name: "Rzeczowy" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się zapisać.");
  expect(screen.getByRole("radio", { name: "Coach" })).toBeChecked();
});

it("without the switch there is no list", () => {
  show();
  expect(screen.queryByText("Co AI o Tobie wie")).toBeNull();
});

it("says that no AI reads the list until the person lets one in", () => {
  const { unmount } = show({ items, isUsed: true, readers: [] });
  expect(screen.getByText("Żadne AI nie czyta tej listy")).toBeInTheDocument();
  expect(screen.queryByRole("switch")).toBeNull();
  unmount();
  show({ items, isUsed: true, readers: ["Claude"] });
  expect(screen.getByText("Z dostępem: Claude")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "AI korzysta z tej listy" })).toBeChecked();
});

it("a forgotten thing can be restored", async () => {
  show({ items, isUsed: true, readers: [] });
  await press("Zapomnij: Szybko tracę zapał");
  expect(actions.forgetMemory).toHaveBeenCalledExactlyOnceWith("a");
  await press("Cofnij: Szybko tracę zapał");
  expect(actions.restoreMemories.mock.calls[0][0]).toMatchObject([{ id: "a", origin: "onboarding" }]);
});

it("forgets everything only after a question, and shows it again when that failed", async () => {
  actions.forgetMemories.mockResolvedValue({ ok: false, message: "Nie udało się usunąć." });
  show({ items, isUsed: true, readers: [] });
  await press("Zapomnij wszystko");
  expect(actions.forgetMemories).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Zapomnij wszystko" }));
  expect(actions.forgetMemories.mock.calls[0][0]).toHaveLength(2);
  expect(await screen.findByText("Nie udało się usunąć.")).toBeInTheDocument();
  expect(screen.getByText("Szybko tracę zapał")).toBeInTheDocument();
  await press("Zapomnij: Szybko tracę zapał");
  expect(screen.getByRole("button", { name: "Cofnij: Szybko tracę zapał" })).toBeInTheDocument();
});

it("while one thing is corrected, no other form can take its place", async () => {
  show({ items, isUsed: true, readers: [] });
  await press("Popraw: Szybko tracę zapał");
  expect(screen.getByRole("button", { name: "Popraw: Regularnie trenować" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Dopisz" })).toBeDisabled();
  await userEvent.type(screen.getByRole("textbox"), " szybko{Enter}");
  expect(actions.editMemory).toHaveBeenCalledExactlyOnceWith("a", "Szybko tracę zapał szybko");
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Popraw: Szybko tracę zapał szybko" })).toHaveFocus());
});

it("forgetting everything during a correction does not block adding", async () => {
  show({ items, isUsed: true, readers: [] });
  await press("Popraw: Szybko tracę zapał");
  await press("Zapomnij wszystko");
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Zapomnij wszystko" }));
  expect(screen.getByRole("button", { name: "Dopisz" })).toBeEnabled();
});

it("a new thing that was not saved stays in the field", async () => {
  actions.addMemory.mockResolvedValue({ ok: false, message: "To wygląda na hasło." });
  show({ items: [], isUsed: true, readers: [] });
  await press("Dopisz");
  const field = screen.getByRole("textbox", { name: "Nowa rzecz do zapamiętania" });
  await userEvent.type(field, "We wtorki chór{Enter}");
  expect(actions.addMemory).toHaveBeenCalledExactlyOnceWith("We wtorki chór");
  expect(await screen.findByText("To wygląda na hasło.")).toBeInTheDocument();
  expect(field).toHaveValue("We wtorki chór");
});
