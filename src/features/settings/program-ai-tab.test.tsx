import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { changeProgramAccess, disconnectApp, refresh } = vi.hoisted(() => ({ changeProgramAccess: vi.fn(), disconnectApp: vi.fn(), refresh: vi.fn() }));
vi.mock("@/features/desktop-ai/connect-action", () => ({ changeProgramAccess }));
vi.mock("@/features/mcp/disconnect-action", () => ({ disconnectApp }));
vi.mock("@/features/assistant/actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import type { ProgramSettings } from "@/features/desktop-ai/load-desktop-ai";
import { ProgramAiTab } from "./program-ai-tab";

const moduleRow = (key: string, label: string, health = false) => ({ key, label, health, text: "Opis", closed: false });
const modules = [moduleRow("calendar", "Kalendarz i Dziś"), moduleRow("sport", "Sport", true), moduleRow("habits", "Nawyki i sen", true)] as ProgramSettings["modules"];
const access: ProgramSettings["access"] = { id: "a", since: "12.11.2026", read: ["calendar", "habits"], change: ["calendar"], health: ["habits"], about: false };
const box = (name: string) => screen.getByRole("checkbox", { name });
const dialog = () => within(screen.getByRole("alertdialog"));

beforeEach(() => {
  vi.resetAllMocks();
  changeProgramAccess.mockResolvedValue({ ok: true, id: "b" });
});

it("new health data wait for the consent, and only then are saved", async () => {
  const user = userEvent.setup();
  render(<ProgramAiTab asksAbout modules={modules} access={access} />);
  await user.click(box("Sport: modyfikacja"));
  await user.click(dialog().getByRole("button", { name: "Anuluj" }));
  expect(box("Sport: odczyt")).not.toBeChecked();
  await user.click(box("Sport: modyfikacja"));
  await user.click(dialog().getByRole("button", { name: "Udostępnij" }));
  expect(box("Sport: odczyt")).toBeChecked();
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenCalledExactlyOnceWith({ read: ["calendar", "habits", "sport"], change: ["calendar", "sport"], about: false, agreed: ["sport"], from: "a" }));
  // The next save starts from what this one has made
  await user.click(box("Nawyki i sen: odczyt"));
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenLastCalledWith({ read: ["calendar", "sport"], change: ["calendar", "sport"], about: false, agreed: ["sport"], from: "b" }));
});

it("taking away the reading takes away the changing, and the last module stays", async () => {
  const user = userEvent.setup();
  render(<ProgramAiTab asksAbout modules={modules} access={access} />);
  await user.click(box("Kalendarz i Dziś: odczyt"));
  expect(box("Kalendarz i Dziś: modyfikacja")).not.toBeChecked();
  await user.click(box("Nawyki i sen: odczyt"));
  expect(screen.getByRole("alert")).toHaveTextContent("Zostaw co najmniej jeden moduł");
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenCalledExactlyOnceWith({ read: ["habits"], change: [], about: false, agreed: [], from: "a" }));
});

it("disconnects after a confirmation, and only when the save on its way has ended", async () => {
  let end = (_: { ok: true }) => {};
  changeProgramAccess.mockReturnValue(new Promise((resolve) => (end = resolve)));
  disconnectApp.mockResolvedValue({ ok: true });
  const user = userEvent.setup();
  render(<ProgramAiTab asksAbout modules={modules} access={access} />);
  await user.click(box("Kalendarz i Dziś: modyfikacja"));
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenCalled());
  await user.click(screen.getByRole("button", { name: "Rozłącz Claude" }));
  await user.click(dialog().getByRole("button", { name: "Rozłącz" }));
  expect(disconnectApp).not.toHaveBeenCalled();
  await act(async () => end({ ok: true }));
  await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(disconnectApp).toHaveBeenCalledWith("a");
});

it("without a connection there is only the way to connect", () => {
  render(<ProgramAiTab asksAbout modules={modules} access={null} />);
  expect(screen.getByRole("link", { name: "Połącz Claude" })).toHaveAttribute("href", "/asystent/polacz?skad=ustawienia");
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("what the person says about themselves is given and taken back without touching the modules", async () => {
  const user = userEvent.setup();
  render(<ProgramAiTab asksAbout modules={modules} access={access} />);
  await user.click(box("O Tobie: odczyt"));
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenLastCalledWith({ read: ["calendar", "habits"], change: ["calendar"], about: true, agreed: [], from: "a" }));
  await user.click(box("O Tobie: odczyt"));
  await vi.waitFor(() => expect(changeProgramAccess).toHaveBeenLastCalledWith({ read: ["calendar", "habits"], change: ["calendar"], about: false, agreed: [], from: "b" }));
});
