import { test } from "../e2e/helpers/test";
import { createNoonAccount } from "../e2e/helpers/projects";
import { clickUntil, onScreen, pause, report, slowSaves, tab, at } from "./lib";

async function step(name: string, run: () => Promise<unknown>) { try { report(name, await run()); } catch (e) { report(name, { failed: String(e).slice(0, 600) }); } }

test("modules, saves slowed by 4 s", async ({ page }) => {
  test.setTimeout(240_000);
  await createNoonAccount(page, "m");
  await slowSaves(page, 4000);
  for (let n = 0; n < 3; n++) {
    await page.goto("/wydatki"); await pause(2500);
    await step(`expense ${n}`, async () => {
      await page.getByRole("button", { name: "Dodaj wydatek", exact: true }).first().click();
      const dialog = page.getByRole("dialog", { name: "Dodaj wydatek" });
      await dialog.getByRole("textbox", { name: /Kwota/ }).fill("24,50");
      await dialog.getByRole("textbox", { name: /Na co/ }).fill(`Zakup${n}`);
      const shownMs = await clickUntil(page, dialog.getByRole("button", { name: "Dodaj wydatek", exact: true }), onScreen(`Zakup${n}`));
      return { shownMs, tabMs: await clickUntil(page, tab(page, "/nawyki"), at("/nawyki")) };
    });
    await pause(6000);
    await page.goto("/nawyki"); await pause(2500);
    await step(`habit ${n}`, async () => {
      await page.getByTestId("web-habits").getByRole("button", { name: "Dodaj nawyk", exact: true }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Nazwa").fill(`Nowy${n}`);
      await dialog.getByRole("button", { name: "Dalej" }).click();
      await dialog.getByRole("button", { name: "Dalej" }).click();
      const shownMs = await clickUntil(page, dialog.getByRole("button", { name: "Dodaj nawyk" }), onScreen(`Nowy${n}`));
      return { shownMs, tabMs: await clickUntil(page, tab(page, "/kalendarz"), at("/kalendarz")) };
    });
    await pause(6000);
  }
});
