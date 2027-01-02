import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity } from "react";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";

const { router, vault } = vi.hoisted(() => ({ router: { refresh: vi.fn() }, vault: { status: "" } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/features/vault/vault-provider", () => ({ useVault: () => ({ ...vault }) }));

import { Toaster } from "@/components/ui/sonner";
import { useEntryToast } from "./use-entry-toast";

// The real sonner: the test checks what is visible in the messages
let show: ReturnType<typeof useEntryToast>;
function Harness() {
  const message = useEntryToast();
  return <button onClick={() => (show = message)}>weź</button>;
}
const tree = (mode: "visible" | "hidden" = "visible") => (
  <>
    <Toaster />
    <Activity mode={mode}>
      <Harness />
    </Activity>
  </>
);
function start() {
  const { rerender } = render(tree());
  fireEvent.click(screen.getByText("weź"));
  return {
    lock: () => {
      vault.status = "locked";
      rerender(tree());
    },
    hide: () => rerender(tree("hidden")),
  };
}
const copied = () => act(async () => show("Skopiowano hasło do GitHub", "Skopiowano"));

beforeEach(async () => {
  vault.status = "unlocked";
  router.refresh.mockClear();
});

it.each(["lock", "hide"] as const)("%s: the message loses the entry name at once and closes", async (action) => {
  const tree = start();
  await copied();
  expect(await screen.findByText("Skopiowano hasło do GitHub")).toBeInTheDocument();
  tree[action]();
  await waitFor(() => expect(document.body.textContent).not.toContain("GitHub"));
  await waitFor(() => expect(screen.queryByText("Skopiowano")).not.toBeInTheDocument());
});

it("a copy finished after a lock does not give the name from the start", async () => {
  start().lock();
  await copied();
  expect(await screen.findByText("Skopiowano")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain("GitHub");
});

it("a message closed earlier does not return on a lock", async () => {
  const tree = start();
  await copied();
  await screen.findByText("Skopiowano hasło do GitHub");
  act(() => void toast.dismiss());
  await waitFor(() => expect(screen.queryByText("Skopiowano hasło do GitHub")).not.toBeInTheDocument());
  tree.lock();
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(screen.queryByText("Skopiowano")).not.toBeInTheDocument();
});
