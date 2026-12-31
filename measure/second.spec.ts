import { test } from "../e2e/helpers/test";
import type { Page } from "@playwright/test";
import { clickSlot, TUESDAY } from "../e2e/helpers/calendar";
import { createAccount } from "../e2e/helpers/habits";
import { clickUntil, onScreen, pause, report, seedLife, slowSaves, tab } from "./lib";

const habit = (page: Page, i: number) => page.getByTestId("web-today").getByRole("button", { name: new RegExp(`: Nawyk${i}$`) }).first();
const content = `[...document.querySelectorAll('[data-testid="web-habits"] a')].some((e) => e.textContent.includes('Nawyk0') && e.checkVisibility())`;
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];
async function step(name: string, run: () => Promise<unknown>) { try { report(name, await run()); } catch (e) { report(name, { failed: String(e).slice(0, 600) }); } }

test("second", async ({ page }) => {
  const userId = await createAccount(page, "m");
  await seedLife(userId);
  const visit = async (checks: number) => {
    const all: number[] = [];
    for (let n = 0; n < 5; n++) {
      await page.goto("/dzis"); await pause(3000);
      for (let i = 0; i < checks; i++) await habit(page, i).click();
      all.push(await clickUntil(page, tab(page, "/nawyki"), content));
      await pause(2500);
    }
    return { median: median(all), all };
  };
  await step("content of /nawyki, no save", () => visit(0));
  await step("content of /nawyki right after 1 check", () => visit(1));
  await step("content of /nawyki right after 5 checks", () => visit(5));
  await slowSaves(page, 4000);
  await page.goto(`/kalendarz?widok=tydzien&data=${TUESDAY}`); await pause(3000);
  await step("calendar: new block, save slowed by 4 s", async () => {
    await clickSlot(page, TUESDAY, 1080);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill("Wolny zapis");
    const shown = clickUntil(page, dialog.getByRole("button", { name: "Dodaj blok" }), onScreen("Wolny zapis"));
    await pause(1500);
    const box = (await tab(page, "/nawyki").boundingBox())!;
    const tabReachable = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('a[href="/nawyki"]')), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    return { blockShownMs: await shown, tabReachableWhileSaving: tabReachable };
  });
});
