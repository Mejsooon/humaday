import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/projekty", useRouter: () => ({ refresh }) }));

import { AskProvider } from "./ask-provider";
import { AskSwitch } from "./ask-switch";
import { claudeHref } from "./claude-link";

const fetched = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/projekty");
  vi.stubGlobal("fetch", fetched);
});

const page = (connected: boolean) => (
  <AskProvider claude={{ connected }}>
    <main>
      <header data-ask-keep="">
        <AskSwitch />
      </header>
      <ul>
        <li data-ask="project" data-ask-ref="#1a2b3c4d" data-ask-label="Drony" data-ask-detail="termin za 3 dni">
          Drony
        </li>
        <li data-ask="project" data-ask-label="Strona">
          Strona
        </li>
      </ul>
    </main>
  </AskProvider>
);
async function openBubble(label = "Drony") {
  if (screen.getByRole("switch", { name: /Zapytaj/ }).getAttribute("aria-checked") === "false") act(() => void fireEvent.keyDown(document, { key: "j", ctrlKey: true }));
  act(() => void fireEvent.click(screen.getByText(label, { selector: "li" })));
  return within(await screen.findByRole("dialog", { name: `Pytanie o: ${label}` }));
}
const asked = (link: HTMLElement) => new URL(link.getAttribute("href")!);

it("opens a new chat in Claude with the question, the name and the number, and nothing else of the place", async () => {
  render(page(true));
  const bubble = await openBubble();
  await userEvent.click(bubble.getByRole("button", { name: "Co mnie blokuje?" }));
  const link = bubble.getByRole("link", { name: "Otwórz w Claude" });
  const url = asked(link);
  expect(url.origin + url.pathname).toBe("https://claude.ai/new");
  expect(url.searchParams.get("q")).toBe("Co mnie blokuje?\n\nChodzi o „Drony” w Humaday, moduł Projekty, numer #1a2b3c4d.");
  expect(link).toHaveAttribute("target", "_blank");

  link.addEventListener("click", (e) => e.preventDefault());
  await userEvent.click(link);
  expect(bubble.getByText("Pytanie czeka w Claude")).toBeInTheDocument();
  expect(asked(bubble.getByRole("link", { name: "Otwórz jeszcze raz" })).href).toBe(url.href);
  // The assistant of the app is not asked
  expect(fetched).not.toHaveBeenCalled();
});

it("copies the same text, and an empty question can be neither copied nor opened", async () => {
  const user = userEvent.setup();
  render(page(true));
  const bubble = await openBubble();
  const field = bubble.getByRole("textbox", { name: "Pytanie albo prośba" });
  await user.clear(field);
  expect(bubble.getByRole("button", { name: "Otwórz w Claude" })).toBeDisabled();
  expect(bubble.getByRole("button", { name: "Kopiuj pytanie" })).toBeDisabled();
  await user.type(field, "Zdążę & co dalej?");
  await user.click(bubble.getByRole("button", { name: "Kopiuj pytanie" }));
  expect(bubble.getByRole("button", { name: "Skopiowane" })).toBeInTheDocument();
  expect(await navigator.clipboard.readText()).toBe(asked(bubble.getByRole("link", { name: "Otwórz w Claude" })).searchParams.get("q"));
});

it("another place starts with its own question", async () => {
  render(page(true));
  const field = () => screen.getByRole("textbox", { name: "Pytanie albo prośba" });
  await openBubble();
  await userEvent.type(field(), " Na pewno?");
  await openBubble("Strona");
  expect(field()).toHaveValue("Zdążę w terminie?");
});

it("without a connection it leads to Connections, and the return with a connection brings the question", async () => {
  const { rerender } = render(page(false));
  const bubble = await openBubble();
  expect(bubble.getByRole("link", { name: "Połącz Claude" })).toHaveAttribute("href", "/ustawienia/polaczenia");
  expect(bubble.queryByRole("link", { name: "Otwórz w Claude" })).toBeNull();
  rerender(page(true));
  expect(bubble.getByRole("link", { name: "Otwórz w Claude" })).toBeInTheDocument();
});

it("the plan is refreshed after a longer look elsewhere", () => {
  vi.useFakeTimers();
  try {
    render(page(true));
    fireEvent.blur(window);
    vi.advanceTimersByTime(500);
    fireEvent.focus(window);
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.blur(window);
    vi.advanceTimersByTime(5000);
    fireEvent.focus(window);
    expect(refresh).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("a name cut in the middle of an emoji still gives a link", () => {
  expect(claudeHref(`${"a".repeat(47)}🏃`.slice(0, 48))).toContain("https://claude.ai/new?q=a");
});

it("a failed read of the connection hides the mode and leaves the screen with what was typed", () => {
  const shell = (claude: { connected: boolean } | null) => (
    <AskProvider claude={claude}>
      <AskSwitch />
      <input aria-label="Notatka" />
    </AskProvider>
  );
  const { rerender } = render(shell({ connected: true }));
  fireEvent.change(screen.getByLabelText("Notatka"), { target: { value: "w toku" } });
  expect(screen.getByRole("switch")).toBeInTheDocument();
  rerender(shell(null));
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByLabelText("Notatka")).toHaveValue("w toku");
});
