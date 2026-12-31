import { test } from "../e2e/helpers/test";
import type { Page, Response } from "@playwright/test";
import { clickSlot, TUESDAY } from "../e2e/helpers/calendar";
import { createAccount } from "../e2e/helpers/habits";
import { at, clickUntil, isSave, onScreen, pause, report, seedLife, tab, takeLog } from "./lib";

const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];

// One save: the POST, the queries before and after the last write, and everything the browser asked for in the next 2.5 s
async function save(page: Page, name: string, act: (i: number) => Promise<number>, times = 5) {
  const rows: Record<string, number>[] = [];
  let sample: string[] = [];
  for (let i = 0; i < times; i++) {
    await pause(1500);
    await takeLog();
    const extra: string[] = [];
    let post: Promise<void> | null = null;
    let start = 0, end = 0;
    const onRequest = (r: import("@playwright/test").Request) => { if (isSave(r) && !start) start = Date.now(); else if (["fetch", "document"].includes(r.resourceType())) extra.push(`${r.method()} ${new URL(r.url()).pathname}`); };
    const onResponse = (r: Response) => { if (isSave(r.request()) && !post) post = r.finished().then(() => { end = Date.now(); }); };
    page.on("request", onRequest); page.on("response", onResponse);
    const shown = await act(i);
    await pause(2500);
    await post;
    page.off("request", onRequest); page.off("response", onResponse);
    const log = await takeLog();
    const during = log.filter((e) => e.at >= start && e.at <= end);
    const writes = during.filter((e) => (e.method !== "GET" && !e.path.startsWith("/auth") && !/rpc\/(get|load|list|read)/.test(e.path)));
    const lastWrite = Math.max(0, ...writes.slice(0, 1).map((e) => e.end));
    rows.push({ shown, post: end - start, untilWritten: lastWrite - start, redraw: end - lastWrite, queries: during.length, queriesBefore: during.filter((e) => e.at <= lastWrite).length, queriesAfterResponse: log.length - during.length, extraRequests: extra.length });
    if (i === 1) sample = [...during.map((e) => `${e.at - start}-${e.end - start} ${e.method} ${e.path}`), `EXTRA ${extra.join(", ")}`];
  }
  report(name, Object.fromEntries(Object.keys(rows[0]).map((k) => [k, median(rows.map((r) => r[k]))])));
  report(`${name} (all posts)`, rows.map((r) => r.post));
  report(`${name} (sample)`, sample);
}

test("cost", async ({ page }) => {
  const userId = await createAccount(page, "m");
  await seedLife(userId);
  const week = `/kalendarz?widok=tydzien&data=${TUESDAY}`;
  await page.goto(week); await pause(2000);
  await save(page, "calendar: new block", async (i) => {
    await clickSlot(page, TUESDAY, 780 + i * 60);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill(`Pomiar${i}`);
    return clickUntil(page, dialog.getByRole("button", { name: "Dodaj blok" }), onScreen(`Pomiar${i}`));
  });
  await page.goto("/dzis"); await pause(2000);
  await save(page, "today: habit check", (i) => clickUntil(page, page.getByTestId("web-today").getByRole("button", { name: new RegExp(`: Nawyk${i}$`) }).first(), `[...document.querySelectorAll('button[aria-pressed=true]')].some((e) => /Nawyk${i}$/.test(e.getAttribute('aria-label') ?? ''))`));
  await save(page, "today: quick add", async (i) => {
    await page.keyboard.press("Control+Shift+K");
    const dialog = page.getByRole("dialog", { name: "Szybkie dodawanie" });
    await dialog.getByRole("textbox").first().fill(`blok Szybki${i} 22:${10 + i}-23:00`);
    await pause(800);
    return clickUntil(page, dialog.locator('button[type="submit"]'), onScreen(`Szybki${i}`));
  });
  for (const path of ["/nawyki", "/kalendarz", "/sport", "/dzis"]) {
    const url: number[] = [], queries: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.goto(path === "/dzis" ? "/nawyki" : "/dzis"); await pause(2000); await takeLog();
      url.push(await clickUntil(page, tab(page, path), at(path)));
      await pause(2000); queries.push((await takeLog()).length);
    }
    report(`tab ${path}`, { url: median(url), queries: median(queries) });
  }
});
