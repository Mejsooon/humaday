import { useMemo } from "react";

const MAX_WIDTH = 320;

// A block of the day view takes almost the whole width of the window, so a popover beside it would not fit on either
// side. Only the left part of such a block, with its title, counts as the anchor.
export function usePopoverAnchor(element: HTMLElement | null, side: "right" | "bottom") {
  return useMemo(
    () => ({
      current:
        element && side === "right"
          ? {
              contextElement: element,
              getBoundingClientRect: () => {
                const rect = element.getBoundingClientRect();
                return new DOMRect(rect.x, rect.y, Math.min(rect.width, MAX_WIDTH), rect.height);
              },
            }
          : element,
    }),
    [element, side],
  );
}
