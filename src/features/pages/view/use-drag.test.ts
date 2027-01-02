import { fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useDrag } from "./use-drag";

it("the click that ends a drag does not count, a new press right after it does", () => {
  const { result } = renderHook(() => useDrag());
  const drag = { cursor: "grabbing", threshold: 5, onMove: vi.fn(), onEnd: vi.fn() };
  const press = () => result.current.start({ button: 0, clientX: 0, clientY: 0 }, drag);
  press();
  fireEvent(window, new MouseEvent("pointermove", { clientX: 20, clientY: 0 }));
  fireEvent(window, new MouseEvent("pointerup"));
  expect(drag.onEnd).toHaveBeenCalledExactlyOnceWith(false);
  expect(result.current.justDropped()).toBe(true);
  press();
  fireEvent(window, new MouseEvent("pointerup"));
  expect(result.current.justDropped()).toBe(false);
});
