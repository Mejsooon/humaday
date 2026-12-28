import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ approveConnection: vi.fn(), denyConnection: vi.fn() }));
vi.mock("./connect-actions", () => actions);

import { ConnectForm } from "./connect-form";
import { connectModules } from "./consent";

const draw = (health_consent = true) =>
  render(
    <ConnectForm id="r1" app={{ name: "Claude", company: "Anthropic", host: "claude.ai" }} email="a@b.pl" modules={connectModules({ modules: ["projekty", "odzywianie"], health_consent })} isFree />,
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
  await user.click(box("Projekty: zmienia"));
  expect(box("Projekty: czyta")).toBeChecked();
  await user.click(box("Projekty: czyta"));
  expect(box("Projekty: zmienia")).not.toBeChecked();
  await user.click(box("Projekty: zmienia"));
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledWith({ id: "r1", read: ["projects"], change: ["projects"], health: false });
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się połączyć.");
});

it("ticking everything never gives changes, or health data without the consent", async () => {
  const user = userEvent.setup();
  draw(false);
  await user.click(screen.getByRole("button", { name: "Zaznacz całe czytanie" }));
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledWith({ id: "r1", read: ["calendar", "projects", "habits"], change: [], health: false });
});

it("health data go only with their own consent, which another module ends", async () => {
  const user = userEvent.setup();
  const consent = () => screen.queryByRole("checkbox", { name: /^Zgadzam się/ });
  draw();
  await user.click(box("Projekty: czyta"));
  expect(consent()).toBeNull();
  await user.click(box("Sport: czyta"));
  expect(consent()).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Zaznacz zgodę");
  expect(actions.approveConnection).not.toHaveBeenCalled();
  await user.click(consent()!);
  await user.click(box("Odżywianie: zmienia"));
  expect(consent()).not.toBeChecked();
  expect(consent()).toHaveAccessibleName(/Sport, Odżywianie\.$/);
  await user.click(consent()!);
  await user.click(box("Sport: czyta"));
  expect(consent()).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Połącz" }));
  expect(actions.approveConnection).toHaveBeenCalledExactlyOnceWith({ id: "r1", read: ["projects", "food"], change: ["food"], health: true });
});
