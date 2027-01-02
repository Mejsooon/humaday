import { randomUUID } from "node:crypto";

import { MCP_CONSENT_VERSION } from "../src/features/mcp/consent";
import { adminClient } from "./helpers/account";
import { seedBlock } from "./helpers/calendar";
import { createNoonAccount } from "./helpers/projects";
import { expect, test } from "./helpers/test";

test.describe("the ask mode without the assistant of the app", () => {
  test.use({ actionTimeout: 10_000 });
  test.skip(!process.env.E2E_SUPABASE, "needs a local Supabase");

  test("a click on a block prepares a question for Claude, also right after connecting it", async ({ page }, info) => {
    const { userId, today } = await createNoonAccount(page, info.project.name);
    const blockId = await seedBlock(userId, { title: "Fryzjer", date: today, startMin: 900 });
    await page.goto("/dzis");
    await expect(page.getByRole("link", { name: "Rozmowy" })).toHaveCount(0);

    const toggle = page.getByRole("switch", { name: /Zapytaj/ });
    const open = async () => {
      await expect(async () => {
        if (!(await toggle.isChecked())) await toggle.click();
        await expect(toggle).toBeChecked({ timeout: 1000 });
      }).toPass();
      await page.locator('#tresc [data-ask="block"][data-ask-label="Fryzjer"]').click();
      return page.getByRole("dialog", { name: "Pytanie o: Fryzjer" });
    };
    await expect((await open()).getByRole("link", { name: "Połącz Claude" })).toBeVisible();

    const connection = { user_id: userId, client_id: randomUUID(), client_name: "Claude", read_modules: ["calendar"], change_modules: [], consent_version: MCP_CONSENT_VERSION };
    expect((await adminClient().from("mcp_connections").insert(connection)).error).toBeNull();
    await page.reload();
    const bubble = await open();
    await bubble.getByRole("textbox", { name: "Pytanie albo prośba" }).fill("Przesuń na 17:00");
    const href = await bubble.getByRole("link", { name: "Otwórz w Claude" }).getAttribute("href");
    expect(new URL(href!).searchParams.get("q")).toBe(`Przesuń na 17:00\n\nChodzi o „Fryzjer” w Humaday, moduł Kalendarz, numer #${blockId.slice(0, 8)}.`);

    // What the assistant had is not there, and its old addresses do not break
    await page.goto("/ustawienia/polaczenia");
    await expect(page.getByRole("group", { name: "Claude" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Sekcje ustawień" }).getByRole("link", { name: "Asystent" })).toHaveCount(0);
  });
});
