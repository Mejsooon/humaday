import { Activity } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { connectProgram, router } = vi.hoisted(() => ({ connectProgram: vi.fn(), router: { replace: vi.fn(), refresh: vi.fn() } }));
vi.mock("../connect-action", () => ({ connectProgram }));
vi.mock("@/features/assistant/actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => router, unstable_rethrow: () => {} }));

import type { AiState } from "@/lib/desktop";
import { ConnectScreen, type ConnectData } from "./connect-screen";

const moduleRow = (key: string, label: string, health: boolean) => ({ key, label, health, text: "Opis", closed: false });
const data = { connected: false, isAdult: true, read: [], change: [], about: false, asksAbout: false, modules: [moduleRow("calendar", "Kalendarz i Dziś", false), moduleRow("sport", "Sport", true)] } as unknown as ConnectData;
const check = vi.fn<() => Promise<AiState>>();
const signIn = vi.fn<() => Promise<AiState>>();

beforeEach(() => {
  vi.resetAllMocks();
  check.mockResolvedValue("ready");
  connectProgram.mockResolvedValue({ ok: true });
  vi.stubGlobal("rhytmDesktop", { ai: { check, signIn } });
});
afterEach(() => void vi.unstubAllGlobals());

const button = (name: string) => screen.getByRole("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });

it("under 18 stops before the AI is looked for and saves nothing", async () => {
  const user = userEvent.setup();
  render(<ConnectScreen data={{ ...data, isAdult: false }} />);
  expect(button("Dalej")).toBeDisabled();
  await user.click(screen.getByRole("radio", { name: "16 albo 17 lat" }));
  await user.click(button("Dalej"));
  await heading("Claude połączysz po 18. urodzinach");
  expect(check).not.toHaveBeenCalled();
  expect(connectProgram).not.toHaveBeenCalled();
});

it("does not connect without the consent to health data", async () => {
  const user = userEvent.setup();
  render(<ConnectScreen data={data} />);
  await heading("Co AI może zobaczyć?");
  expect(button("Połącz")).toBeDisabled();
  await user.click(screen.getByRole("checkbox", { name: "Sport: modyfikacja" }));
  await user.click(button("Połącz"));
  expect(screen.getByText(/Zaznacz zgodę albo odznacz moduły/)).toBeInTheDocument();
  expect(connectProgram).not.toHaveBeenCalled();

  await user.click(screen.getByRole("checkbox", { name: /Zgadzam się/ }));
  await user.click(button("Połącz"));
  await heading("Claude jest połączony");
  expect(connectProgram).toHaveBeenCalledExactlyOnceWith({ read: ["sport"], change: ["sport"], health: true, about: false, adult: true });
  expect(screen.getByRole("link", { name: "Zacznij rozmowę" })).toHaveAttribute("href", "/asystent");
});

it("logged out signs in, and an earlier connection needs no second choice", async () => {
  check.mockResolvedValue("signed-out");
  let signedIn!: (state: AiState) => void;
  signIn.mockReturnValue(new Promise((resolve) => (signedIn = resolve)));
  render(<ConnectScreen data={{ ...data, connected: true }} />);
  await screen.findByText("Claude Code znaleziony");
  await act(async () => signedIn("ready"));
  await heading("Claude jest połączony");
  expect(connectProgram).not.toHaveBeenCalled();
});

it("an answer of an earlier try does not overwrite the newer one", async () => {
  const answers: ((state: AiState) => void)[] = [];
  check.mockImplementation(() => new Promise((resolve) => void answers.push(resolve)));
  const user = userEvent.setup();
  render(<ConnectScreen data={data} />);
  await user.click(await screen.findByRole("button", { name: "Sprawdź ponownie" }));
  await act(async () => answers[1]("missing"));
  await act(async () => answers[0]("ready"));
  await heading("Nie widzę Claude Code na tym komputerze");
});

it("in a browser leaves for today", () => {
  vi.stubGlobal("rhytmDesktop", undefined);
  render(<ConnectScreen data={data} />);
  expect(router.replace).toHaveBeenCalledWith("/dzis");
});

it("each visit starts from the beginning", async () => {
  const user = userEvent.setup();
  const screenIn = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <ConnectScreen data={{ ...data, isAdult: false }} />
    </Activity>
  );
  const { rerender } = render(screenIn("visible"));
  await user.click(screen.getByRole("radio", { name: "16 albo 17 lat" }));
  await user.click(button("Dalej"));
  await heading("Claude połączysz po 18. urodzinach");
  rerender(screenIn("hidden"));
  rerender(screenIn("visible"));
  await heading("Ile masz lat?");
  expect(button("Dalej")).toBeDisabled();

  check.mockReturnValue(new Promise(() => {}));
  await user.click(screen.getByRole("radio", { name: "18 lat albo więcej" }));
  await user.click(button("Dalej"));
  await heading("Łączę z Claude Code");
  rerender(screenIn("hidden"));
  rerender(screenIn("visible"));
  await heading("Ile masz lat?");
});

it("a connection without the confirmed age is made again, so that the age is saved", async () => {
  const user = userEvent.setup();
  render(<ConnectScreen data={{ ...data, connected: true, isAdult: false, read: ["calendar"] }} />);
  await user.click(screen.getByRole("radio", { name: "18 lat albo więcej" }));
  await user.click(button("Dalej"));
  await heading("Co AI może zobaczyć?");
  await user.click(button("Połącz"));
  await heading("Claude jest połączony");
  expect(connectProgram).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ adult: true, read: ["calendar"] }));
});

it("one more health module needs the consent again, and reading what it covers does not tick it", async () => {
  const user = userEvent.setup();
  render(<ConnectScreen data={{ ...data, modules: [...data.modules, moduleRow("food", "Odżywianie", true)] } as unknown as ConnectData} />);
  await heading("Co AI może zobaczyć?");
  await user.click(screen.getByRole("checkbox", { name: "Sport: odczyt" }));
  const consent = screen.getByRole("checkbox", { name: /Zgadzam się/ });
  await user.click(consent);
  expect(consent).toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Odżywianie: odczyt" }));
  expect(consent).not.toBeChecked();
  await user.click(button("Pokaż moduły"));
  expect(screen.getByText("Sport, Odżywianie")).toBeVisible();
  expect(consent).not.toBeChecked();
});

it("on the start screens asks nothing of the program until the person chooses, and can be left out", async () => {
  const user = userEvent.setup();
  render(<ConnectScreen data={data} from="start" />);
  await heading("Połącz AI, którego używasz");
  expect(check).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Pomiń na razie" })).toHaveAttribute("href", "/dzis");

  // An answer that comes after going back does not move the screen
  let answer!: (state: AiState) => void;
  check.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await user.click(button("Dalej"));
  await heading("Łączę z Claude Code");
  await user.click(button("Wstecz"));
  await act(async () => answer("ready"));
  await heading("Połącz AI, którego używasz");

  await user.click(button("Dalej"));
  await heading("Co AI może zobaczyć?");
});
