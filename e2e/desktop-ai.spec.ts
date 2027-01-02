import type { Page } from "@playwright/test";

import { adminClient } from "./helpers/account";
import { createCalendarAccount, seedBlock } from "./helpers/calendar";
import { shiftDate, warsawToday } from "./helpers/habits";
import { expect, test } from "./helpers/test";

// The conversation with the AI of the person in the desktop app, on the real server and database. The program and Claude
// Code are replaced: the page gets a bridge that calls the tools as the question says.
test.use({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 RhytmDesktop/0.8.0" });
test.skip(!process.env.E2E_SUPABASE, "needs a local Supabase");

// "dodaj <title> <date>" and "usuń <title>" use the tools, "czytaj" reads the calendar, files are read back, anything else only answers
async function addBridge(page: Page) {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    type Question = { messageId: string; text: string; files?: { name: string; data: string }[]; history: { role: string; text: string }[] };
    let messageId = "";
    const call = async (name: string, input: object) => {
      const response = await fetch("/api/program/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", "x-humaday-program": "1", "x-humaday-message": messageId },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }),
      });
      const body = await response.text();
      if (!response.ok) return `HTTP ${response.status} ${body}`;
      const line = body.split("\n").find((l) => l.startsWith("data: {"))?.slice(6) ?? body;
      return JSON.parse(line).result.content[0].text as string;
    };
    const ai = {
      files: true,
      check: async () => "ready",
      signIn: async () => "ready",
      stop: async () => {},
      onEvent: () => () => {},
      async ask(question: Question) {
        messageId = question.messageId;
        if (question.files) return { ok: true, text: `Mam ${question.files.map(({ name, data }) => `${name} (${data.length})`).join(", ")}.` };
        const [verb, title, date] = question.text.split(" ");
        if (verb === "dodaj") return { ok: true, text: await call("change", { changes: [{ kind: "add_block", title, date, start: "13:00", minutes: 60 }] }) };
        if (verb === "czytaj") return { ok: true, text: (await call("read", { module: "calendar" })).slice(0, 200) };
        if (verb !== "usuń") return { ok: true, text: "Jasne." };
        const line = (await call("read", { module: "calendar" })).split("\n").find((l) => l.startsWith("[") && l.includes(title));
        return { ok: true, text: await call("change", { changes: [{ kind: "delete_block", id: /^\[(\w+)\]/.exec(line ?? "")?.[1] }] }) };
      },
    };
    Object.assign(window, { rhytmDesktop: { platform: "win32", ai, onCommand: () => () => {}, getInfo: async () => ({ version: "0.8.0", startWithSystem: false }), secretCopied: async () => {}, clearSecret: async () => false, setStartWithSystem: async () => false } });
  });
}

async function ask(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Wiadomość" }).fill(text);
  await page.getByRole("button", { name: "Wyślij", exact: true }).click();
}

test("connects Claude, changes the plan in a conversation and deletes only with the button", async ({ page }, info) => {
  await addBridge(page);
  const { userId } = await createCalendarAccount(page, info.project.name);
  const admin = adminClient();
  const tomorrow = shiftDate(warsawToday(), 1);
  await seedBlock(userId, { title: "Fryzjer", date: tomorrow, startMin: 15 * 60 });
  const blocks = async () => {
    const { data, error } = await admin.from("blocks").select("title").eq("user_id", userId).order("title");
    if (error) throw new Error(error.message);
    return data.map(({ title }) => title);
  };

  // Connecting: the age, the data and the consent
  await page.getByRole("link", { name: "Asystent", exact: true }).click();
  await page.getByRole("link", { name: /Claude/ }).click();
  await page.getByText("18 lat albo więcej").click();
  await page.getByRole("button", { name: "Dalej" }).click();
  await page.getByRole("checkbox", { name: "Kalendarz i Dziś: modyfikacja" }).click();
  await page.getByRole("button", { name: "Połącz", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Claude jest połączony" })).toBeVisible();
  await page.getByRole("link", { name: "Zacznij rozmowę" }).click();

  // The greeting is there at once and is saved with the first answer
  await page.getByRole("button", { name: "Brak czasu" }).click();
  await expect(page.getByText("Jasne.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/asystent\/[0-9a-f-]{36}$/);

  // A file goes to the program, and the server gets and keeps only its name
  const sent: string[] = [];
  page.on("request", (request) => void sent.push(request.postData() ?? ""));
  await page.locator("input[type=file]").setInputFiles({ name: "notatki.txt", mimeType: "text/plain", buffer: Buffer.from("kolokwium") });
  await expect(page.getByRole("list", { name: "Pliki do wysłania" })).toContainText("notatki.txt");
  await ask(page, "Kiedy?");
  await expect(page.getByText("Mam notatki.txt (9).", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByRole("list", { name: "Dołączone pliki" })).toContainText("notatki.txt");
  await expect(page.getByText("Kiedy?", { exact: true })).toBeVisible();
  expect(sent.join("\n")).toContain("notatki.txt");
  expect(sent.join("\n")).not.toContain("kolokwium");

  // A change is done at once and can be undone
  await ask(page, `dodaj Ankieta ${tomorrow}`);
  await expect(page.getByRole("button", { name: "Cofnij", exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await blocks()).toEqual(["Ankieta", "Fryzjer"]);
  await page.getByRole("button", { name: "Cofnij", exact: true }).click();
  await expect(page.getByText("cofnięte", { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await blocks()).toEqual(["Fryzjer"]);

  // A deletion waits for the person, also after a reload
  await ask(page, "usuń Fryzjer");
  await expect(page.getByText("czeka na Ciebie")).toBeVisible({ timeout: 20_000 });
  expect(await blocks()).toEqual(["Fryzjer"]);
  await page.reload();
  await expect(page.getByText("Co ostatnio najbardziej Cię męczy?")).toBeVisible();
  await page.getByRole("button", { name: "Przenieś do Kosza" }).click();
  await expect.poll(blocks, { timeout: 20_000 }).toEqual([]);

  // Once the answer has ended, its id opens nothing
  const last = await admin.from("assistant_messages").select("id").eq("user_id", userId).eq("role", "assistant").order("seq", { ascending: false }).limit(1).single();
  const readWith = (id: string) => page.evaluate(async (id) => {
    const response = await fetch("/api/program/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", "x-humaday-program": "1", "x-humaday-message": id },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read", arguments: { module: "calendar" } } }),
    });
    return `${response.status} ${await response.text()}`;
  }, id);
  const lastId = last.data!.id as string;
  expect(await readWith(lastId)).toContain("Ta odpowiedź została już zakończona. Niczego nie odczytano.");

  // "Zapytaj AI" answers at the clicked place, which goes along as a description, and the conversation is in Asystent
  await seedBlock(userId, { title: "Dentysta", date: warsawToday(), startMin: 15 * 60 });
  await page.goto("/dzis");
  const toggle = page.getByRole("switch", { name: /Zapytaj AI/ });
  await expect(async () => {
    if (!(await toggle.isChecked())) await toggle.click();
    await expect(toggle).toBeChecked({ timeout: 1000 });
  }).toPass();
  await page.locator('#tresc [data-ask="block"][data-ask-label="Dentysta"]').click();
  const bubble = page.getByRole("dialog", { name: "Pytanie o: Dentysta" });
  await bubble.getByRole("textbox", { name: "Pytanie albo prośba" }).fill("Co dalej?");
  await bubble.getByRole("button", { name: "Wyślij" }).click();
  await expect(bubble.getByText("Jasne.", { exact: true })).toBeVisible({ timeout: 20_000 });
  await bubble.getByRole("link", { name: "Otwórz w Asystencie" }).click();
  await expect(page).toHaveURL(/\/asystent\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Co dalej?", { exact: true })).toBeVisible();

  // Settings change the data it may use, and disconnecting ends the access
  await page.goto("/ustawienia/polaczenia");
  const openModules = async () => (await admin.from("mcp_connections").select("read_modules").eq("user_id", userId).is("ended_at", null)).data?.map((c) => c.read_modules);
  expect(await openModules()).toEqual([["calendar"]]);
  await page.getByRole("checkbox", { name: "Projekty: odczyt" }).click();
  await expect.poll(openModules, { timeout: 20_000 }).toEqual([["calendar", "projects"]]);
  await page.getByRole("button", { name: "Rozłącz Claude" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Rozłącz" }).click();
  // The open dialog hides the page behind it, so the button below counts as hidden before the access has ended
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.getByRole("link", { name: "Połącz Claude" })).toBeVisible();
  expect(await readWith(lastId)).toBe('403 {"code":"not-connected"}');
  await page.goto("/asystent");
  await expect(page.getByRole("heading", { name: "Połącz AI, żeby tu rozmawiać" })).toBeVisible();
});

test("the start screens end with connecting the AI, which can be left out", async ({ page }, info) => {
  await addBridge(page);
  const { userId } = await createCalendarAccount(page, info.project.name);
  const { error } = await adminClient().from("profiles").update({ onboarded_at: null, onboarding_step: 3, goals: ["train"] }).eq("user_id", userId);
  expect(error).toBeNull();
  await page.goto("/onboarding/7");
  await page.getByRole("button", { name: "Pomiń na razie" }).click();
  await expect(page.getByRole("heading", { name: "Jak AI ma z Tobą rozmawiać?" })).toBeVisible();
  await page.getByRole("button", { name: /^Dalej/ }).click();
  await expect(page.getByRole("heading", { name: "Połącz AI, którego używasz" })).toBeVisible();
  await page.getByRole("link", { name: "Pomiń na razie" }).click();
  await expect(page).toHaveURL(/\/dzis$/);
});

test.describe("in a browser", () => {
  test.use({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36" });

  test("there is no conversation with an AI", async ({ page }, info) => {
    await createCalendarAccount(page, info.project.name);
    await expect(page.getByRole("link", { name: "Kalendarz" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Asystent", exact: true })).toHaveCount(0);
    await page.goto("/asystent");
    await expect(page).toHaveURL(/\/dzis$/);
  });
});
