import { createEvent, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { watchPageDrop } from "./page-drop";

it("a drop on a page in the sidebar does not reach the editor; a drop elsewhere does", () => {
  document.body.innerHTML = '<ul><li data-page-drop="p2" data-title="Plan"><a id="page">Plan</a></li></ul><p id="other"></p>';
  const editor = vi.fn();
  document.addEventListener("drop", editor);
  const onDrop = vi.fn();
  const [page, other] = [document.getElementById("page")!, document.getElementById("other")!];

  watchPageDrop(onDrop);
  const over = createEvent.dragOver(page);
  fireEvent(page, over);
  expect(over.defaultPrevented).toBe(true);
  fireEvent.drop(page);
  expect(onDrop).toHaveBeenCalledExactlyOnceWith({ id: "p2", title: "Plan" });
  expect(editor).not.toHaveBeenCalled();

  watchPageDrop(onDrop);
  fireEvent.drop(other);
  // The drag is over: a later one of something else is not taken
  fireEvent.drop(page);
  expect(editor).toHaveBeenCalledTimes(2);
  expect(onDrop).toHaveBeenCalledTimes(1);
  document.removeEventListener("drop", editor);
});
