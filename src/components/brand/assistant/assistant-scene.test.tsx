import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { AssistantScene, type AssistantTarget } from "./assistant-scene";

function Frame({ target }: { target: AssistantTarget }) {
  return (
    <div data-account="">
      <input aria-label="E-mail" />
      <div data-password="">
        <input aria-label="Hasło" type="password" />
      </div>
      <aside>
        <AssistantScene target={target} />
      </aside>
    </div>
  );
}

const pose = () => document.querySelector<HTMLElement>("[data-pose]")?.dataset.pose;

describe("AssistantScene", () => {
  it("watches the text, closes its eyes at a password and peeks at a shown one", async () => {
    render(<Frame target={{ color: "#CFE0EE", pose: "think" }} />);
    await waitFor(() => expect(pose()).toBe("think"));
    await userEvent.click(screen.getByLabelText("E-mail"));
    await waitFor(() => expect(pose()).toBe("watch"));
    await userEvent.click(screen.getByLabelText("Hasło"));
    await waitFor(() => expect(pose()).toBe("covered"));
    screen.getByLabelText("Hasło").setAttribute("type", "text");
    await waitFor(() => expect(pose()).toBe("peek"));
  });

  it("ignores the fields after an error and cheers after a success", async () => {
    const { rerender } = render(<Frame target={{ color: "#F4CBC6", pose: "sad", wrong: true }} />);
    await userEvent.click(screen.getByLabelText("Hasło"));
    await waitFor(() => expect(pose()).toBe("sad"));
    rerender(<Frame target={{ color: "#FCE1A6", joy: true }} />);
    await waitFor(() => expect(pose()).toBe("happy"));
  });
});
