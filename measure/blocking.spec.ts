import { test } from "../e2e/helpers/test";
import { clickSlot, TUESDAY } from "../e2e/helpers/calendar";
import { createAccount } from "../e2e/helpers/habits";
import { createNoonAccount } from "../e2e/helpers/projects";
import { at, clickUntil, onScreen, pause, report, seedFood, seedLife, slowSaves, tab } from "./lib";

const SLOW = 4000;
const habit = (page: import("@playwright/test").Page, i: number) => page.getByTestId("web-today").getByRole("button", { name: new RegExp(`: Nawyk${i}$`) }).first();
async function step(name: string, run: () => Promise<unknown>) { try { report(name, await run()); } catch (e) { report(name, { failed: String(e).slice(0, 600) }); } }
const go = async (page: import("@playwright/test").Page, path: string) => { await page.goto(path); await pause(2500); };

test("blocking today and calendar", async ({ page }) => {
  const userId = await createAccount(page, "m");
  await seedLife(userId);
  await go(page, "/dzis");
  await step("control: /dzis -> /nawyki, no save", () => clickUntil(page, tab(page, "/nawyki"), at("/nawyki")));
  await go(page, "/dzis");
  await slowSaves(page, SLOW);
  await step("today: habit check shows", () => clickUntil(page, habit(page, 0), `[...document.querySelectorAll('button[aria-pressed=true]')].some((e) => /Nawyk0$/.test(e.getAttribute('aria-label') ?? ''))`));
  await step("today: tab after 1 habit check", () => clickUntil(page, tab(page, "/nawyki"), at("/nawyki")));
  await go(page, "/dzis"); await pause(SLOW);
  await step("today: tab after 3 quick habit checks", async () => { for (const i of [1, 2, 3]) await habit(page, i).click(); return clickUntil(page, tab(page, "/nawyki"), at("/nawyki"), 25_000); });
  await step("then a second tab while the queue is still running", () => clickUntil(page, tab(page, "/kalendarz"), at("/kalendarz"), 25_000));
  await pause(SLOW * 4);
  await go(page, "/dzis");
  await step("today: tab, then a check on the old screen at once, tab again", async () => { await habit(page, 4).click(); await tab(page, "/nawyki").click(); await tab(page, "/kalendarz").click(); return clickUntil(page, tab(page, "/dzis"), at("/dzis"), 25_000); });
  await pause(SLOW * 2);

  await go(page, `/kalendarz?widok=tydzien&data=${TUESDAY}`);
  await step("calendar: new block", async () => {
    await clickSlot(page, TUESDAY, 1080);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill("Wolny zapis");
    await page.waitForLoadState("networkidle");
    const closed = clickUntil(page, dialog.getByRole("button", { name: "Dodaj blok" }), onScreen("Wolny zapis"));
    await pause(1000);
    const box = await tab(page, "/nawyki").boundingBox();
    const reachable = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('a[href="/nawyki"]')), { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 });
    return { blockShownMs: await closed, tabClickableWhileSaving: reachable };
  });
  await pause(SLOW * 2);
  await go(page, `/kalendarz?widok=tydzien&data=${TUESDAY}`);
  await step("calendar: tab right after a new block", async () => {
    await clickSlot(page, TUESDAY, 1200);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill("Drugi zapis");
    await page.waitForLoadState("networkidle");
    await dialog.getByRole("button", { name: "Dodaj blok" }).click();
    return clickUntil(page, tab(page, "/nawyki"), at("/nawyki"), 25_000);
  });
  await pause(SLOW * 2);
  await go(page, "/dzis");
  await step("quick add: block shows on today", async () => {
    await page.keyboard.press("Control+Shift+K");
    const dialog = page.getByRole("dialog", { name: "Szybkie dodawanie" });
    await dialog.getByLabel("Co chcesz dodać?").fill("blok matma 23:00");
    await page.waitForLoadState("networkidle");
    return clickUntil(page, dialog.getByRole("button", { name: "Dodaj", exact: true }), onScreen("atma"));
  });
});
