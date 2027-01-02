// A database block dragged from the editor onto a page in the sidebar ([data-page-drop] holds the id of the page, data-title its title).
// Listens on the window, before the editor: it takes drops also next to itself and would move the block inside the
// document.
export function watchPageDrop(onDrop: (page: { id: string; title: string }) => void) {
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let over: HTMLElement | null = null;
  const mark = (el: HTMLElement | null) => {
    if (el === over) return;
    over?.removeAttribute("data-drop-over");
    el?.setAttribute("data-drop-over", "");
    over = el;
  };
  const end = () => {
    mark(null);
    controller.abort();
  };
  const pageUnder = (e: DragEvent) => (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-page-drop]") : null);
  window.addEventListener(
    "dragover",
    (e) => {
      const el = pageUnder(e);
      mark(el);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    },
    options,
  );
  window.addEventListener(
    "drop",
    (e) => {
      const el = pageUnder(e);
      end();
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      onDrop({ id: el.dataset.pageDrop!, title: el.dataset.title ?? "" });
    },
    options,
  );
  window.addEventListener("dragend", end, options);
}
