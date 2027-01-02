import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ approveConnection: vi.fn(), denyConnection: vi.fn() }));
vi.mock("./connect-actions", () => actions);

import { ConnectForm } from "./connect-form";
import { connectModules } from "./consent";

const draw = (health_consent = true) =>
  render(
    <ConnectForm id="r1" app={{ name: "Claude", company: "Anthropic", host: "claude.ai" }} email="a@b.pl" modules={connectModules({ modules: ["projekty", "odzywianie"], health_consent })} asksAbout isFree />,
  );
const box = (name: string) => screen.getByRole("checkbox", { name });

beforeEach(() => {
  actions.approveConnection.mockReset().mockResolvedValue({ ok: false, message: "Nie udało się połączyć." });
});

it("nothing is ticked in advance and nothing can be sent without a module", () => {
  draw();
  for (const item of screen.getAllByRole("checkbox")) expect(item).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Połącz" })).toBeDisabled();
});

it("a change needs reading, both ways", async () => {
  const user = userEvent.setup();
  draw();
  await user.click(box("Projekty: modyfikacja"));
  expect(box("Projekty: odczyt")).toBeChecked();
  await user.click(box("Projekty: odczyt"));
  expect(box("Projekty: modyfikacja")).not.toBeChecked();
  await user.click(box("Projekty: modyfikacja"));
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledWith({ id: "r1", read: ["projects"], change: ["projects"], health: false, about: false });
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się połączyć.");
});

it("ticking everything never gives changes, or health data without the consent", async () => {
  const user = userEvent.setup();
  draw(false);
  await user.click(screen.getByRole("button", { name: "Zaznacz cały odczyt" }));
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledWith({ id: "r1", read: ["calendar", "projects", "habits"], change: [], health: false, about: false });
});

it("what the person says about themselves is ticked only by itself", async () => {
  const user = userEvent.setup();
  draw(false);
  await user.click(box("O Tobie: odczyt"));
  await user.click(screen.getByRole("button", { name: "Zaznacz cały odczyt" }));
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledWith(expect.objectContaining({ about: true }));
});

it("health data go only with their own consent, which another module ends", async () => {
  const user = userEvent.setup();
  const consent = () => screen.queryByRole("checkbox", { name: /^Zgadzam się/ });
  draw();
  await user.click(box("Projekty: odczyt"));
  expect(consent()).toBeNull();
  await user.click(box("Sport: odczyt"));
  expect(consent()).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Zaznacz zgodę");
  expect(actions.approveConnection).not.toHaveBeenCalled();
  await user.click(consent()!);
  await user.click(box("Odżywianie: modyfikacja"));
  expect(consent()).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Pokaż moduły", expanded: false }));
  expect(screen.getByText("Sport, Odżywianie")).toBeVisible();
  expect(consent()).not.toBeChecked();
  await user.click(consent()!);
  await user.click(box("Sport: odczyt"));
  expect(consent()).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledExactlyOnceWith({ id: "r1", read: ["projects", "food"], change: ["food"], health: true, about: false });
});

it("where the data go is always shown, the rest opens from the keyboard", async () => {
  const user = userEvent.setup();
  draw();
  expect(screen.getByText(/trafią do firmy/)).toHaveTextContent("Anthropic");
  const more = screen.getByRole("button", { name: "Co to znaczy?", expanded: false });
  const rest = screen.getByText(/nie zobaczy Haseł i Stron/);
  expect(rest).not.toBeVisible();
  more.focus();
  await user.keyboard("{Enter}");
  expect(more).toHaveAttribute("aria-expanded", "true");
  expect(rest).toBeVisible();
});
