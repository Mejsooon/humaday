import type { Page } from "@playwright/test";
import { expect, test } from "./helpers/test";

import { adminClient } from "./helpers/account";
import { shiftDate } from "./helpers/habits";
import { createNoonAccount, seedProject } from "./helpers/projects";

// Holds every save in the browser until `release`, so a test never depends on how slow the save is. With `fail` the
// connection breaks instead.
async function holdSaves(page: Page) {
  let open!: (fail: boolean) => void;
  const gate = new Promise<boolean>((resolve) => (open = resolve));
  let held = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.headers()["next-action"] === undefined || request.postData() === "[]") return route.fallback();
    held += 1;
    await ((await gate) ? route.abort() : route.continue());
  });
  return { held: () => held, release: () => open(false), fail: () => open(true) };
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
});
