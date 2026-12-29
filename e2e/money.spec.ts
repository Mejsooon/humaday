import { expect, test } from "./helpers/test";

import { waitForSave, seedRenewal } from "./helpers/calendar";
import { adminClient } from "./helpers/account";
import { openMonth } from "./helpers/pages";
import { warsawToday, createAccount } from "./helpers/habits";

// Renewals count from the real today in the profile's time zone (Europe/Warsaw). createAccount waits for the new day just
// before midnight.
test.describe("Expenses and subscriptions", () => {
  test.use({ actionTimeout: 10_000 });
  test.skip(!process.env.E2E_SUPABASE, "needs a local Supabase");

  test("an expense is in the list and the sum of the month, \"Cofnij\" takes it back", async ({ page }, info) => {
    await createAccount(page, info.project.name);
    await page.goto("/pieniadze");
    await expect(page).toHaveURL(/\/wydatki$/);
    const month = page.getByRole("region", { name: "Odczyt miesiąca" });
    await page.getByRole("button", { name: "Dodaj wydatek", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: /Kwota/ }).fill("24,50");
    await dialog.getByRole("textbox", { name: /Na co/ }).fill("Biedronka");
    const saved = waitForSave(page);
    await dialog.getByRole("button", { name: "Dodaj wydatek", exact: true }).click();
    await saved;
    const row = page.getByRole("row").filter({ hasText: "Biedronka" });
    await expect(row).toContainText("24,50");
    await expect(month).toContainText("24,50");

    const undone = waitForSave(page);
    await page.getByRole("button", { name: "Cofnij", exact: true }).click();
    await undone;
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Wydatki/, level: 1 })).toBeVisible();
    await expect(row).toHaveCount(0);
  });

  test("a new subscription is in the list and the sum, \"Cofnij\" takes it back", async ({ page }, info) => {
    await createAccount(page, info.project.name);
    // The former address leads here
    await page.goto("/pieniadze/subskrypcje");
    await expect(page).toHaveURL(/\/subskrypcje$/);
    const monthly = page.getByRole("region", { name: "Odczyt stałych płatności" });
    await page.getByRole("button", { name: "Dodaj subskrypcję", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Nazwa" }).fill("Netflix");
    await dialog.getByRole("textbox", { name: "Cena" }).fill("43");
    await dialog.getByRole("button", { name: "Dalej", exact: true }).click();
    await dialog.getByRole("radio", { name: "Za miesiąc" }).click();
    await dialog.getByRole("button", { name: "Dalej", exact: true }).click();
    const saved = waitForSave(page);
    await dialog.getByRole("button", { name: "Dodaj", exact: true }).click();
    await saved;
    const row = page.getByRole("row").filter({ hasText: "Netflix" });
    await expect(row).toContainText("43,00");
    await expect(monthly).toContainText("43,00");

    const undone = waitForSave(page);
    await page.getByRole("button", { name: "Cofnij", exact: true }).click();
    await undone;
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(row).toHaveCount(0);
  });

  test("today's renewal is saved once and counts in the month once, also after a reload", async ({ page }, info) => {
    const userId = await createAccount(page, info.project.name);
    await seedRenewal(page, userId, { title: "Netflix", amount: 43, date: warsawToday() });
    // The second visit looks for missing renewals once more
    for (const visit of ["first visit", "second visit"]) {
      await test.step(visit, async () => {
        await page.goto("/subskrypcje");
        await expect(page.getByRole("row").filter({ hasText: "Netflix" })).toHaveCount(1);
        const { data, error } = await adminClient().from("money_transactions").select("amount, renewal_date").eq("user_id", userId);
        if (error) throw error;
        expect(data).toEqual([{ amount: 43, renewal_date: warsawToday() }]);
        await openMonth(page);
        await expect(page.getByRole("row").filter({ hasText: "Netflix" })).toHaveCount(1);
        await expect(page.getByRole("region", { name: "Odczyt miesiąca" })).toContainText("43,00");
      });
    }
  });
});
