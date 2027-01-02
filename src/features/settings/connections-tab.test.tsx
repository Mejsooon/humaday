import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { disconnectApp, forgetOldApproval, listChanges, refresh, undoChange } = vi.hoisted(() => ({ disconnectApp: vi.fn(), forgetOldApproval: vi.fn(), listChanges: vi.fn(), refresh: vi.fn(), undoChange: vi.fn() }));
vi.mock("@/features/mcp/reconnect-action", () => ({ forgetOldApproval }));
vi.mock("@/features/mcp/disconnect-action", () => ({ disconnectApp }));
vi.mock("@/features/assistant/changes/change-actions", () => ({ undoChange, redoChange: vi.fn(), listChanges, refreshChange: vi.fn(), applyChange: vi.fn(), declineChange: vi.fn(), chooseChange: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import type { ChangeView } from "@/features/assistant/changes/change-store";
import { ConnectionsTab } from "./connections-tab";
import { SettingsTabs } from "./settings-tabs";

const claude = { id: "a", outdated: false, name: "Claude" as const, read: ["Kalendarz i Dziś", "Sport"], change: ["Kalendarz i Dziś"], closed: [], needsConsent: false, since: "12.11.2026" };
const gpt = { id: "b", outdated: false, name: "ChatGPT" as const, read: ["Projekty"], change: [], closed: [], needsConsent: false, since: "wczoraj" };
const change: ChangeView = {
  id: "c", kind: "request", state: "applied", text: "", note: null, chosen: null, messageId: null, createdAt: "2026-11-17T15:24:00Z", appliedAt: "2026-11-17T15:24:00Z", canUndo: true, isExpired: false, app: "Claude",
  card: { type: "change", modules: ["calendar"], title: "Blok dodany", openTitle: "", rows: [["Raport", "15:00", "jutro 16:00"]], link: { href: "/", label: "" } },
};
const show = (props: Partial<React.ComponentProps<typeof ConnectionsTab>> = {}) =>
  render(<ConnectionsTab plan="free" apps={[claude, gpt]} used={6} resetsOn="1 grudnia" address="https://humaday.app/api/mcp" changes={[change]} clock={{ timezone: "Europe/Warsaw", today: "2026-11-17", clock: "24" }} {...props} />);

beforeEach(() => void vi.resetAllMocks());

it("disconnects one app only after a confirmation", async () => {
  disconnectApp.mockResolvedValue({ ok: true });
  show();
  await userEvent.click(screen.getByRole("button", { name: "Rozłącz ChatGPT" }));
  expect(disconnectApp).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Rozłącz" }));
  expect(disconnectApp).toHaveBeenCalledWith("b");
  expect(screen.queryByRole("group", { name: "ChatGPT" })).toBeNull();
  expect(screen.getByRole("group", { name: "Claude" })).toBeInTheDocument();
});

it("a failed disconnecting says so and leaves the app on the list", async () => {
  disconnectApp.mockRejectedValue(new Error("offline"));
  show();
  await userEvent.click(screen.getByRole("button", { name: "Rozłącz Claude" }));
  const dialog = within(screen.getByRole("alertdialog"));
  await userEvent.click(dialog.getByRole("button", { name: "Rozłącz" }));
  expect(await dialog.findByText(/Nie udało się rozłączyć/)).toBeInTheDocument();
  const cancel = dialog.getByRole("button", { name: "Anuluj" });
  await waitFor(() => expect(cancel).toBeEnabled());
  await userEvent.click(cancel);
  expect(screen.getByRole("group", { name: "Claude" })).toBeInTheDocument();
});

it("an app waiting for a new consent can be connected again, the desktop app only inside it", async () => {
  forgetOldApproval.mockResolvedValue(undefined);
  listChanges.mockResolvedValue(null);
  show({ apps: [{ ...claude, outdated: true }, { ...claude, id: "p", name: "Program", outdated: true }, gpt] });
  expect(within(screen.getByRole("group", { name: "Claude" })).queryByText(/Sport/)).toBeNull();
  const links = screen.getAllByRole("link", { name: /^Połącz ponownie/ });
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute("href", "https://claude.ai/customize/connectors");
  await userEvent.click(links[0]);
  expect(forgetOldApproval).toHaveBeenCalledWith("a");
  window.dispatchEvent(new Event("focus"));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("copies the address and shows the steps of the chosen app", async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole("button", { name: "Kopiuj" }));
  expect(await navigator.clipboard.readText()).toBe("https://humaday.app/api/mcp");
  await user.click(screen.getByRole("radio", { name: "ChatGPT" }));
  expect(screen.getByRole("link", { name: "Otwórz ChatGPT" })).toHaveAttribute("href", "https://chatgpt.com/plugins");
});

it("Free has a limit that can run out, Pro has none", () => {
  const { unmount } = show({ used: 250 });
  expect(screen.getByText("Limit zmian się skończył.")).toBeInTheDocument();
  unmount();
  show({ plan: "pro", used: 41 });
  expect(screen.queryByText("Limit zmian się skończył.")).toBeNull();
  expect(screen.queryByText(/\/ 250/)).toBeNull();
});

it("a change says which app made it, also after undoing and bringing back", async () => {
  show();
  const row = within(screen.getByRole("group", { name: /Raport/ }));
  expect(row.getByText(/przez Claude/)).toBeInTheDocument();
  const { app: _, ...reply } = change;
  undoChange.mockResolvedValue({ ok: false, message: "Zmieniono później.", conflict: "x", change: reply });
  await userEvent.click(row.getByRole("button", { name: /^Cofnij/ }));
  expect(row.getByText(/przez Claude/)).toBeInTheDocument();
});

it("the tab shows only where MCP is on", () => {
  const { rerender } = render(<SettingsTabs active="ogolne" assistant />);
  expect(screen.queryByRole("link", { name: "Połączenia" })).toBeNull();
  rerender(<SettingsTabs active="ogolne" connections />);
  expect(screen.getByRole("link", { name: "Połączenia" })).toHaveAttribute("href", "/ustawienia/polaczenia");
});
