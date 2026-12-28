import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ saveConsent: vi.fn(), saveAddressForm: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CONSENT_VERSION } from "./access";
import { FirstRun } from "./first-run";

const moduleSwitch = (name: string) => screen.getByRole("switch", { name: `Może czytać: ${name}` });
const general = () => screen.getByRole("checkbox", { name: /^Zgadzam się, żeby/ });
const health = () => screen.queryByRole("checkbox", { name: /danych o zdrowiu z modułów/ });
const start = () => screen.getByRole("button", { name: /^Zacznij/ });

beforeEach(() => {
  actions.saveConsent.mockReset().mockResolvedValue({ ok: true });
});

it("nothing starts without the consent, also without any data", async () => {
  const user = userEvent.setup();
  const onStarted = vi.fn();
  render(<FirstRun accountModules={[]} onStarted={onStarted} />);
  expect(general()).not.toBeChecked();
  expect(health()).toBeNull();
  await user.click(start());
  expect(screen.getByRole("alert")).toHaveTextContent("Bez tej zgody asystent nie może odpowiadać.");
  expect(actions.saveConsent).not.toHaveBeenCalled();
  await user.click(general());
  await user.click(start());
  expect(actions.saveConsent).toHaveBeenCalledExactlyOnceWith([], null, CONSENT_VERSION, false, false, { data: true, health: false });
  expect(onStarted).toHaveBeenCalledOnce();
});

it("health data have their own consent, which another list of modules ends", async () => {
  const user = userEvent.setup();
  render(<FirstRun accountModules={[]} onStarted={vi.fn()} />);
  await user.click(general());
  await user.click(moduleSwitch("Sport"));
  await user.click(start());
  expect(screen.getByRole("alert")).toHaveTextContent("Zaznacz zgodę na dane o zdrowiu albo wyłącz te moduły.");
  await user.click(health()!);
  await user.click(moduleSwitch("Nawyki i sen"));
  expect(health()).not.toBeChecked();
  expect(health()).toHaveAccessibleName(/Sport, Nawyki i sen\.$/);
  await user.click(start());
  expect(actions.saveConsent).not.toHaveBeenCalled();
  await user.click(health()!);
  await user.click(start());
  expect(actions.saveConsent).toHaveBeenCalledExactlyOnceWith(["sport", "habits"], null, CONSENT_VERSION, false, false, { data: true, health: true });
});
