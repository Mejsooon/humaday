import { refresh } from "next/cache";

// After a save: the open screen gets new data now, the other visited screens when they are opened. revalidatePath did
// the same and also threw away the prefetched links, so the sidebar asked the server for all of them after every save.
// No user data is in the Next server cache; the first "use cache" with user data needs updateTag next to this.
export function refreshApp() {
  try {
    refresh();
  } catch {
    // refresh() throws outside a Server Action. Connected apps run the actions in a route, where no screen waits.
  }
}
