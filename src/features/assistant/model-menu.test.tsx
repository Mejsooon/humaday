import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});
// A fresh page, which knows only what this browser has stored
const open = async (models: ("sonnet" | "terra")[]) => {
  const [{ ModelMenu }, { chosenModel }] = await Promise.all([import("./model-menu"), import("./chosen-model")]);
  const view = render(<ModelMenu models={models} disabled={false} focusField={() => {}} />);
  return { ...view, chosenModel };
};

it("remembers the chosen model in this browser and sends it with a question", async () => {
  const user = userEvent.setup();
  const first = await open(["sonnet", "terra"]);
  expect(first.chosenModel()).toBeUndefined();
  await user.click(screen.getByRole("button", { name: "Model: Sonnet 5.6" }));
  await user.click(screen.getByRole("menuitemradio", { name: /Terra/ }));
  expect(screen.getByRole("button", { name: "Model: Terra" })).toBeInTheDocument();
  expect(first.chosenModel()).toBe("terra");
  first.unmount();

  vi.resetModules();
  const second = await open(["sonnet", "terra"]);
  expect(screen.getByRole("button", { name: "Model: Terra" })).toBeInTheDocument();
  expect(second.chosenModel()).toBe("terra");
});

it("is not there when only one model has a key", async () => {
  await open(["sonnet"]);
  expect(screen.queryByRole("button")).toBeNull();
});
