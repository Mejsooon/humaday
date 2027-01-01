import type { Page } from "@playwright/test";
import { expect, test } from "./helpers/test";

import { adminClient } from "./helpers/account";
import { shiftDate } from "./helpers/habits";
import { clickSlot, createCalendarAccount, TUESDAY, waitForSave } from "./helpers/calendar";
import { createNoonAccount, seedProject } from "./helpers/projects";

// Holds every save in the browser until `release`, so a test never depends on how slow the save is. With `fail` the
// connection breaks instead, and with `loseAnswer` it breaks only after the server has saved. Later saves go through.
async function holdSaves(page: Page) {
  type Outcome = "continue" | "fail" | "lose";
  let open!: (outcome: Outcome) => void;
  const gate = new Promise<Outcome>((resolve) => (open = resolve));
  let held = 0;
  let opened = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.headers()["next-action"] === undefined || request.postData() === "[]") return route.fallback();
    if (opened) return route.fallback();
    held += 1;
    const outcome = await gate;
    if (outcome === "continue") return route.continue();
    if (outcome === "lose") await route.fetch();
    await route.abort();
  });
  const end = (outcome: Outcome) => () => {
    opened = true;
    open(outcome);
  };
  return { held: () => held, release: end("continue"), fail: end("fail"), loseAnswer: end("lose") };
}

const openHabits = (page: Page) => page.locator('a[href="/nawyki"]:visible').first().click();
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

async function rowOf(table: string, userId: string, columns: string) {
  const { data, error } = await adminClient().from(table).select(columns).eq("user_id", userId).single();
  if (error) throw error;
  return data;
}

async function seedMeal(userId: string, today: string) {
  const admin = adminClient();
  const { data: recipe, error } = await admin.from("food_recipes").insert({ user_id: userId, name: "Zupa testowa", meal: "lu", time_min: 15 }).select("id").single();
  if (error) throw error;
  const { data: product, error: productError } = await admin.from("food_products").insert({ user_id: userId, name: "Składnik", kcal: 350, protein: 20, fat: 10, carbs: 45 }).select("id").single();
  if (productError) throw productError;
  const { error: itemError } = await admin.from("food_recipe_items").insert({ user_id: userId, recipe_id: recipe.id, product_id: product.id, qty: 100, position: 1 });
  if (itemError) throw itemError;
  const { error: entryError } = await admin.from("food_entries").insert({ user_id: userId, date: today, meal: "lu", recipe_id: recipe.id, qty: 1 });
  if (entryError) throw entryError;
}

// The tab opens while the save is still held, and the save reaches the database anyway
async function expectTabOpensDuringSave(page: Page, saves: Awaited<ReturnType<typeof holdSaves>>) {
  await expect.poll(saves.held).toBe(1);
  await openHabits(page);
  await expect(page).toHaveURL(/\/nawyki$/);
  await expect(page.getByTestId("web-habits")).toBeVisible();
  saves.release();
}

test.describe("saves in the background", () => {
  test.use({ actionTimeout: 10_000 });
  test.skip(!process.env.E2E_SUPABASE, "needs a local Supabase");

  test("Food: another tab opens during a save, and the meal is eaten after coming back", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await seedMeal(userId, today);
    await page.goto("/odzywianie");
    const saves = await holdSaves(page);
    const eaten = page.getByRole("checkbox", { name: "Cofnij „zjedzone”: Zupa testowa" });
    await page.getByRole("checkbox", { name: "Zjedz: Zupa testowa" }).click();
    await expect(eaten).toBeChecked();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => rowOf("food_entries", userId, "status")).toEqual({ status: "eaten" });
    await page.locator('a[href="/odzywianie"]:visible').first().click();
    await expect(eaten).toBeChecked();
  });

  test("Food: a save that fails after changing the tab says so there and reverts the meal", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await seedMeal(userId, today);
    await page.goto("/odzywianie");
    const saves = await holdSaves(page);
    await page.getByRole("checkbox", { name: "Zjedz: Zupa testowa" }).click();
    await expect.poll(saves.held).toBe(1);
    await openHabits(page);
    await expect(page).toHaveURL(/\/nawyki$/);
    saves.fail();
    await expect(toast(page, "Nie udało się zapisać")).toBeVisible();
    await page.locator('a[href="/odzywianie"]:visible').first().click();
    await expect(page.getByRole("checkbox", { name: "Zjedz: Zupa testowa" })).not.toBeChecked();
  });

  test("Recipes: another tab opens during a save", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await seedMeal(userId, today);
    await page.goto("/odzywianie/przepisy");
    const saves = await holdSaves(page);
    await page.getByRole("button", { name: "Dodaj do ulubionych: Zupa testowa" }).click();
    await expect(page.getByRole("button", { name: "Usuń z ulubionych: Zupa testowa" })).toBeVisible();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => rowOf("food_recipes", userId, "favorite")).toEqual({ favorite: true });
  });

  test("Projects: another tab opens during a save", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await seedProject(userId, { title: "Portfolio", start: shiftDate(today, -10), due: shiftDate(today, 20), resumed: today });
    await page.goto("/projekty");
    const saves = await holdSaves(page);
    await page.getByRole("button", { name: "Akcje: Portfolio", exact: true }).click();
    await page.getByRole("menuitem", { name: "Wstrzymaj" }).click();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => rowOf("projects", userId, "status")).toEqual({ status: "hold" });
  });

  test("Travel: another tab opens while a trip is being deleted", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    const { error } = await adminClient().from("trips").insert({ user_id: userId, title: "Lizbona", start_date: shiftDate(today, 10), end_date: shiftDate(today, 12), budget: 3000 });
    expect(error).toBeNull();
    await page.goto("/podroze");
    const saves = await holdSaves(page);
    await page.getByRole("button", { name: "Więcej: Lizbona" }).click();
    await page.getByRole("menuitem", { name: "Usuń wyjazd" }).click();
    await page.getByRole("alertdialog", { name: "Usunąć podróż „Lizbona”?" }).getByRole("button", { name: "Usuń podróż" }).click();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(async () => ((await rowOf("trips", userId, "deleted_at")) as unknown as { deleted_at: string | null }).deleted_at).not.toBeNull();
  });

  test("Sport: another tab opens during a save", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    const { error } = await adminClient().from("sport_sessions").insert({ user_id: userId, type: "gym", title: "Trening siłowy", start_local: `${today}T00:00:00`, end_local: `${today}T01:30:00` });
    expect(error).toBeNull();
    await page.goto("/sport");
    const saves = await holdSaves(page);
    await page.getByTestId("web-sport").getByRole("group", { name: "Teraz", exact: true }).getByRole("button", { name: "Niezrobiony" }).click();
    const question = page.getByRole("dialog", { name: /niezrobiony\?$/ });
    await question.getByRole("radio", { name: /^Zostaw jako niezrobiony/ }).click();
    await question.getByRole("radio", { name: "Brak czasu" }).click();
    await question.getByRole("button", { name: "Zostaw jako niezrobiony" }).click();
    await page.keyboard.press("Escape");
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => rowOf("sport_sessions", userId, "skip_reason")).toEqual({ skip_reason: "no_time" });
  });

  test("Subscriptions: another tab opens during a save", async ({ page }, info) => {
    const { userId } = await createNoonAccount(page, info.project.name);
    await page.goto("/subskrypcje");
    const saves = await holdSaves(page);
    await page.getByRole("button", { name: "Kalendarz", exact: true }).click();
    await page.getByRole("switch", { name: /^Odnowienia na ekranie Dziś/ }).click();
    await page.keyboard.press("Escape");
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => rowOf("profiles", userId, "today_show_renewals")).toEqual({ today_show_renewals: false });
  });

  const WEEK_URL = `/kalendarz?widok=tydzien&data=${TUESDAY}`;
  const block = (page: Page, title: string) => page.locator("#tresc").getByRole("button", { name: new RegExp(`^${title}`) });
  async function blocksOf(userId: string) {
    const { data, error } = await adminClient().from("blocks").select("title, start_local").eq("user_id", userId);
    if (error) throw error;
    return data;
  }
  // The new block dialog, filled in and ready to save; what it loads is loaded before the saves are held
  async function fillNewBlock(page: Page, title: string) {
    await page.goto(WEEK_URL);
    await clickSlot(page, TUESDAY, 600);
    await page.getByRole("dialog", { name: "Nowy wpis" }).getByRole("button", { name: /^Blok/ }).click();
    const dialog = page.getByRole("dialog", { name: "Nowy blok" });
    await dialog.getByLabel("Tytuł").fill(title);
    await page.waitForLoadState("networkidle");
    const saves = await holdSaves(page);
    return { dialog, saves, add: () => dialog.getByRole("button", { name: "Dodaj blok" }).click() };
  }

  test("Calendar: a new block shows and another tab opens before the save ends", async ({ page }, info) => {
    const { userId } = await createCalendarAccount(page, info.project.name);
    const { dialog, saves, add } = await fillNewBlock(page, "Algebra");
    await add();
    await expect(dialog).toBeHidden();
    await expect(block(page, "Algebra")).toBeVisible();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(() => blocksOf(userId)).toEqual([{ title: "Algebra", start_local: `${TUESDAY}T10:00:00` }]);
    // Back to the same week; the sidebar link opens the current one
    await page.goBack();
    await expect(block(page, "Algebra")).toBeVisible();
  });

  test("Calendar: a failed new block says so on another tab, and \"Ponów\" adds it once", async ({ page }, info) => {
    const { userId } = await createCalendarAccount(page, info.project.name);
    const { saves, add } = await fillNewBlock(page, "Algebra");
    await add();
    await expect.poll(saves.held).toBe(1);
    await openHabits(page);
    await expect(page).toHaveURL(/\/nawyki$/);
    saves.fail();
    const failure = toast(page, "Nie udało się zapisać");
    await expect(failure).toBeVisible();
    expect(await blocksOf(userId)).toEqual([]);
    await failure.getByRole("button", { name: "Ponów" }).click();
    await expect.poll(() => blocksOf(userId)).toHaveLength(1);
    await page.goto(WEEK_URL);
    await expect(block(page, "Algebra")).toHaveCount(1);
  });

  test("Calendar: \"Ponów\" after a lost answer makes no second block", async ({ page }, info) => {
    const { userId } = await createCalendarAccount(page, info.project.name);
    const { saves, add } = await fillNewBlock(page, "Algebra");
    await add();
    await expect.poll(saves.held).toBe(1);
    saves.loseAnswer();
    const failure = toast(page, "Nie udało się zapisać");
    const repeated = waitForSave(page);
    await failure.getByRole("button", { name: "Ponów" }).click();
    await repeated;
    expect(await blocksOf(userId)).toHaveLength(1);
    await expect(block(page, "Algebra")).toHaveCount(1);
  });

  test("Calendar: quick changes of a block that is still being added end with the last one", async ({ page }, info) => {
    const { userId } = await createCalendarAccount(page, info.project.name);
    const { saves, add } = await fillNewBlock(page, "Wersja 1");
    await add();
    for (const version of [2, 3]) {
      await block(page, `Wersja ${version - 1}`).click();
      await page.getByRole("dialog", { name: "Szczegóły bloku" }).getByRole("button", { name: "Edytuj" }).click();
      const dialog = page.getByRole("dialog", { name: "Edytuj blok" });
      await dialog.getByLabel("Tytuł").fill(`Wersja ${version}`);
      await dialog.getByRole("button", { name: "Zapisz zmiany" }).click();
      await expect(block(page, `Wersja ${version}`)).toBeVisible();
    }
    saves.release();
    await expect.poll(() => blocksOf(userId)).toEqual([{ title: "Wersja 3", start_local: `${TUESDAY}T10:00:00` }]);
    await expect(block(page, "Wersja 3")).toHaveCount(1);
  });

  test("Quick add: a block shows on Today and another tab opens before the save ends", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await page.goto("/dzis");
    const dialog = page.getByRole("dialog", { name: "Szybkie dodawanie" });
    // The shortcut works only after hydration
    await expect(async () => {
      await page.keyboard.press("Control+Shift+K");
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    await dialog.getByLabel("Co chcesz dodać?").fill("blok matma 18:00");
    await page.waitForLoadState("networkidle");
    const saves = await holdSaves(page);
    await dialog.getByLabel("Co chcesz dodać?").press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("web-today").getByText(/matma/i).first()).toBeVisible();
    await expectTabOpensDuringSave(page, saves);
    await expect.poll(async () => (await blocksOf(userId)).map((b) => b.start_local)).toEqual([`${today}T18:00:00`]);
  });

  test("Expenses: a new one shows at once, a failed save says so on another tab, and \"Ponów\" adds it once", async ({ page }, info) => {
    const { userId } = await createNoonAccount(page, info.project.name);
    const expenses = async () => {
      const { data, error } = await adminClient().from("money_transactions").select("description, amount").eq("user_id", userId);
      if (error) throw error;
      return data;
    };
    await page.goto("/wydatki");
    await page.getByRole("button", { name: "Dodaj wydatek", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Dodaj wydatek" });
    await dialog.getByRole("textbox", { name: /Kwota/ }).fill("24,50");
    await dialog.getByRole("textbox", { name: /Na co/ }).fill("Biedronka");
    await page.waitForLoadState("networkidle");
    const saves = await holdSaves(page);
    await dialog.getByRole("button", { name: "Dodaj wydatek", exact: true }).click();
    await expect(dialog).toBeHidden();
    const row = page.getByRole("row").filter({ hasText: "Biedronka" });
    await expect(row).toContainText("24,50");
    await expect.poll(saves.held).toBe(1);
    await openHabits(page);
    await expect(page).toHaveURL(/\/nawyki$/);
    saves.loseAnswer();
    const failure = toast(page, "Nie udało się zapisać");
    await expect(failure).toBeVisible();
    const repeated = waitForSave(page);
    await failure.getByRole("button", { name: "Ponów" }).click();
    await repeated;
    expect(await expenses()).toEqual([{ description: "Biedronka", amount: 24.5 }]);
    await page.locator('a[href="/wydatki"]:visible').first().click();
    await expect(row).toHaveCount(1);
  });

  test("a save asks the server for nothing but itself, and another visited tab still shows it", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    await seedMeal(userId, today);
    await page.goto("/dzis");
    await page.locator('a[href="/odzywianie"]:visible').first().click();
    await page.getByRole("checkbox", { name: "Zjedz: Zupa testowa" }).click();
    await expect.poll(() => rowOf("food_entries", userId, "status")).toEqual({ status: "eaten" });
    await page.waitForLoadState("networkidle");
    const requests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).origin === new URL(page.url()).origin) requests.push(`${r.method()} ${new URL(r.url()).pathname}`);
    });
    await page.getByRole("checkbox", { name: "Cofnij „zjedzone”: Zupa testowa" }).click();
    await expect.poll(() => rowOf("food_entries", userId, "status")).toEqual({ status: "plan" });
    // The sidebar used to ask again for every tab about a second after the save
    await page.waitForTimeout(3000);
    expect(requests).toEqual(["POST /odzywianie"]);
  });
});
