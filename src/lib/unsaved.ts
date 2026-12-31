// Saves in the background: while one runs, or failed and waits for "Ponów", closing the window asks first
let count = 0;
const ask = (event: BeforeUnloadEvent) => event.preventDefault();

// Returns the function that ends this save
export function beginSave(): () => void {
  if (count++ === 0) window.addEventListener("beforeunload", ask);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--count === 0) window.removeEventListener("beforeunload", ask);
  };
}
