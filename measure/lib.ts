import { appendFileSync } from "node:fs";
import type { Locator, Page, Request } from "@playwright/test";
import { adminClient } from "../e2e/helpers/account";
import { seedBlock } from "../e2e/helpers/calendar";
import { seedHabit, seedSleep, shiftDate, warsawToday } from "../e2e/helpers/habits";

export const report = (name: string, data: unknown) => { const line = `RESULT ${name} ${JSON.stringify(data)}\n`; process.stdout.write(line); appendFileSync(`measure/out-${process.pid}.txt`, line); };
export const isSave = (r: Request) => r.method() === "POST" && r.headers()["next-action"] !== undefined && r.postData() !== "[]";
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ms from the click on `target` until `condition` (JS source) is true on the screen; -1 after the limit
export async function clickUntil(page: Page, target: Locator, condition: string, limit = 15_000): Promise<number> {
  await page.evaluate(([c, l]) => {
    const w = window as unknown as { __m: Promise<number> };
    const test = new Function(`return ${c}`) as () => boolean;
    w.__m = new Promise((done) => {
      window.addEventListener("click", () => {
        const t0 = performance.now();
        const tick = () => { const ms = performance.now() - t0; if (test()) done(Math.round(ms)); else if (ms > Number(l)) done(-1); else requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      }, { capture: true, once: true });
    });
  }, [condition, String(limit)]);
  await target.click();
  return page.evaluate(() => (window as unknown as { __m: Promise<number> }).__m);
}
export const onScreen = (text: string) => `[...document.querySelectorAll('#tresc *')].some((e) => e.childElementCount === 0 && e.textContent.includes(${JSON.stringify(text)}) && e.checkVisibility())`;
export const at = (path: string) => `location.pathname === ${JSON.stringify(path)}`;
export const tab = (page: Page, href: string) => page.locator(`a[href="${href}"]:visible`).first();

// Holds every save for `ms` before it leaves the browser
export async function slowSaves(page: Page, ms: number) {
  const sent: number[] = [];
  await page.route("**/*", async (route) => {
    if (!isSave(route.request())) return route.fallback();
    sent.push(Date.now());
    await pause(ms);
    await route.continue().catch(() => {});
  });
  return sent;
}
export async function takeLog() { return (await (await fetch("http://127.0.0.1:54399/__log")).json()) as { at: number; end: number; method: string; path: string }[]; }

// A few weeks of ordinary use
export async function seedLife(userId: string) {
  const today = warsawToday();
  const jobs: Promise<unknown>[] = [];
  for (let i = 0; i < 6; i++) jobs.push(seedBlock(userId, { title: `Seria ${i}`, date: shiftDate(today, -20), startMin: 420 + i * 60, durationMin: 30, recurrence: { freq: "daily" } }));
  for (let i = 0; i < 20; i++) jobs.push(seedBlock(userId, { title: `Blok ${i}`, date: shiftDate(today, i - 10), startMin: 900, durationMin: 45 }));
  for (let i = 0; i < 5; i++) jobs.push(seedHabit(userId, { name: `Nawyk${i}` }));
  for (let i = 0; i < 14; i++) jobs.push(seedSleep(userId, i, "23:00", "07:00"));
  await Promise.all(jobs);
}
export async function seedFood(userId: string, date: string, count: number) {
  const admin = adminClient();
  const { data: p, error } = await admin.from("food_products").insert({ user_id: userId, name: "Składnik", kcal: 350, protein: 20, fat: 10, carbs: 45 }).select("id").single();
  if (error) throw error;
  for (let i = 0; i < count; i++) {
    const { data: r, error: e } = await admin.from("food_recipes").insert({ user_id: userId, name: `Danie${i}`, meal: "lu", time_min: 15 }).select("id").single();
    if (e) throw e;
    await admin.from("food_recipe_items").insert({ user_id: userId, recipe_id: r.id, product_id: p.id, qty: 100, position: 1 });
    await admin.from("food_entries").insert({ user_id: userId, date, meal: "lu", recipe_id: r.id, qty: 1 });
  }
}
