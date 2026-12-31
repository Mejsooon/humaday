import { test } from "../e2e/helpers/test";
import type { Page } from "@playwright/test";
import { clickSlot, TUESDAY } from "../e2e/helpers/calendar";
import { createAccount } from "../e2e/helpers/habits";
import { isSave, pause, report, seedLife, takeLog } from "./lib";

const habit = (page: Page, i: number) => page.getByTestId("web-today").getByRole("button", { name: new RegExp(`: Nawyk${i}$`) }).first();
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];

test("load of one save", async ({ page }) => {
  const userId = await createAccount(page, "m");
  await seedLife(userId);
  let seen: { url: string; save: boolean; prefetch: boolean; at: number; end: number }[] = [];
  const entries = new Map<unknown, (typeof seen)[number]>();
  page.on("request", (r) => {
    if (!r.url().startsWith("http://localhost:3000") || r.url().includes("/_next/static")) return;
    const e = { url: r.url().replace("http://localhost:3000", "").split("?")[0], save: isSave(r), prefetch: Boolean(r.headers()["next-router-prefetch"] ?? r.headers()["next-router-segment-prefetch"]), at: Date.now(), end: 0 };
    entries.set(r, e); seen.push(e);
  });
  const done = (r: unknown) => { const e = entries.get(r); if (e) e.end = Date.now(); };
  page.on("requestfinished", done); page.on("requestfailed", done);
  const measure = async (name: string, act: (n: number) => Promise<unknown>, times: number) => {
    const rows: { saveMs: number; quietMs: number; requests: number; prefetches: number; db: number }[] = [];
    let kinds: Record<string, number> = {};
    for (let n = 0; n < times; n++) {
      await pause(6000); seen = []; await takeLog();
      const t0 = Date.now(); await act(n); await pause(9000);
      const db = await takeLog(); const saves = seen.filter((e) => e.save);
      rows.push({ saveMs: Math.max(...saves.map((e) => e.end - e.at)), quietMs: Math.max(...seen.map((e) => e.end)) - t0, requests: seen.length, prefetches: seen.filter((e) => e.prefetch).length, db: db.length });
      kinds = {}; for (const d of db) kinds[`${d.method} ${d.path}`] = (kinds[`${d.method} ${d.path}`] ?? 0) + 1;
    }
    const m = (k: keyof (typeof rows)[number]) => median(rows.map((r) => r[k]));
    report(`${name} [${process.env.VARIANT}]`, { saveMs: m("saveMs"), quietMs: m("quietMs"), requests: m("requests"), prefetches: m("prefetches"), db: m("db"), all: rows.map((r) => r.saveMs) });
    report(`${name} [${process.env.VARIANT}] queries`, kinds);
  };
  await page.goto("/dzis"); await pause(4000);
  await measure("habit check", (n) => habit(page, n).click(), 5);
  await measure("3 habit checks at once", async () => { for (const i of [0, 1, 2]) await habit(page, i).click(); }, 3);
  await page.goto(`/kalendarz?widok=tydzien&data=${TUESDAY}`); await pause(4000);
  await measure("new block", async (n) => {
    await clickSlot(page, TUESDAY, 1080 + n * 120);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill(`Zapis ${n}`);
    await dialog.getByRole("button", { name: "Dodaj blok" }).click();
  }, 3);
});
