import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingHttpHeaders } from "node:http";
import path from "node:path";

import { expect, type ElectronApplication, type Page } from "@playwright/test";

import type { AiBridge, AiEnd, AiEvent } from "../src/ai/types";
import { closeWindow, exit, launch, test as base, visible } from "./program";

const ID = "0b8f7c1e-3a52-4c0e-9d53-6f1f0f0a7b21";

type AiWindow = Window & { rhytmDesktop: { ai: AiBridge }; events: AiEvent[]; end: AiEnd };
type Started = { pid: number; helper?: number; args: string[]; question?: string; files?: unknown[] };
type Claude = { state(value: string): void; runs(): Started[] };
type Server = { calls: { method: string; headers: IncomingHttpHeaders }[]; answer: "tools" | "redirect" | "refuse" };

const test = base.extend<{ installed: boolean; claude: Claude; server: Server }>({
  installed: [true, { option: true }],
  claude: async ({ userData }, provide) => {
    await provide({
      state: (value) => writeFileSync(path.join(userData, "state"), value),
      runs: () => {
        try {
          return readFileSync(path.join(userData, "runs"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
        } catch {
          return [];
        }
      },
    });
  },
  server: async ({ site }, provide) => {
    const server: Server = { calls: [], answer: "tools" };
    site.route = (request, response) => {
      if (request.url === "/logowanie") {
        response.writeHead(200, { "content-type": "text/html", "set-cookie": ["session=lax; HttpOnly; SameSite=Lax; Path=/", "strict=1; HttpOnly; SameSite=Strict; Path=/"] }).end("<title>Signed in</title>");
        return true;
      }
      if (request.url !== "/api/program/mcp") return false;
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const { id, method } = JSON.parse(body);
        server.calls.push({ method, headers: request.headers });
        if (method === "tools/call" && server.answer === "redirect") return response.writeHead(307, { location: "/logowanie" }).end();
        if (method === "tools/call" && server.answer === "refuse") return response.writeHead(403).end("secret");
        const result = method === "tools/list" ? { tools: [{ name: "read" }] } : { content: [{ type: "text", text: "10:00 Trening" }] };
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      });
      return true;
    };
    await provide(server);
  },
  app: async ({ site, userData, installed, claude, server }, provide) => {
    void server;
    claude.state("ready");
    const command = installed ? [process.execPath, path.join(import.meta.dirname, "fake-claude.mjs")] : [];
    Object.assign(process.env, { HUMADAY_CLAUDE: JSON.stringify(command), FAKE_CLAUDE: userData });
    const app = await launch(userData, site).finally(() => {
      delete process.env.HUMADAY_CLAUDE;
      delete process.env.FAKE_CLAUDE;
    });
    const program = app.process();
    await provide(app);
    // A test may have ended it already
    if (program.exitCode === null) await exit(app);
  },
});

const ready = async (page: Page) => {
  await expect(page).toHaveTitle("Home");
  await page.evaluate(() => {
    const win = window as unknown as AiWindow;
    win.events = [];
    win.rhytmDesktop.ai.onEvent((event) => win.events.push(event));
  });
};
const ask = (page: Page, text: string) =>
  page.evaluate(([messageId, text]) => (window as unknown as AiWindow).rhytmDesktop.ai.ask({ ai: "claude", messageId, text, history: [] }), [ID, text]);
// Without waiting for the end, which comes to window.end
const begin = (page: Page, text: string) =>
  page.evaluate(([messageId, text]) => void (window as unknown as AiWindow).rhytmDesktop.ai.ask({ ai: "claude", messageId, text, history: [] }).then((end) => ((window as unknown as AiWindow).end = end)), [ID, text]);
const events = (page: Page) => page.evaluate(() => (window as unknown as AiWindow).events);
const check = (page: Page, ai = "claude") => page.evaluate((ai) => (window as unknown as AiWindow).rhytmDesktop.ai.check(ai as "claude"), ai);

function alive(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}
const running = (claude: Claude) => claude.runs().flatMap(({ pid, helper }) => [pid, helper ?? pid]).filter(alive);

async function beginAndWait(page: Page, claude: Claude) {
  await ready(page);
  await begin(page, "wait");
  await expect.poll(() => events(page)).toEqual([{ messageId: ID, t: "delta", text: "Zaraz" }]);
  expect(running(claude)).toHaveLength(2);
}

test("has no AI outside Windows", async ({ page }) => {
  test.skip(process.platform === "win32", "there it is");
  await expect(page).toHaveTitle("Home");
  expect(await page.evaluate(() => "ai" in (window as unknown as AiWindow).rhytmDesktop)).toBe(false);
});

test.describe("on Windows", () => {
  test.skip(process.platform !== "win32", "only there it was tried");

  test("answers a question with the data that the window may see", async ({ page, site, claude, server }) => {
    await expect(page).toHaveTitle("Home");
    await page.goto(`http://127.0.0.1:${site.port}/logowanie`);
    await page.goto(`http://127.0.0.1:${site.port}/`);
    await ready(page);
    expect(await ask(page, "Jaki plan?")).toEqual({ ok: true, text: "Masz: 10:00 Trening" });
    expect(await events(page)).toEqual([
      { messageId: ID, t: "delta", text: "Sprawdzam" },
      { messageId: ID, t: "step", tool: "read", module: "calendar" },
      { messageId: ID, t: "replace", text: "" },
      { messageId: ID, t: "delta", text: "Masz: " },
      { messageId: ID, t: "delta", text: "10:00 Trening" },
    ]);
    expect(server.calls.map(({ method }) => method)).toEqual(["tools/list", "tools/call"]);
    const { headers } = server.calls[1];
    expect(headers).toMatchObject({ origin: `http://127.0.0.1:${site.port}`, "x-humaday-program": "1", "x-humaday-message": ID, "content-type": "application/json", "mcp-protocol-version": "2025-06-18" });
    expect(headers.cookie?.split("; ").sort()).toEqual(["session=lax", "strict=1"]);
    expect(headers.authorization).toBeUndefined();
    await expect.poll(() => running(claude)).toEqual([]);
  });

  for (const [answer, text] of [["redirect", "nie jest zalogowana w Humaday"], ["refuse", "nie pozwala teraz"]] as const)
    test(`lets the AI say what is wrong after a ${answer}`, async ({ page, server }) => {
      server.answer = answer;
      await ready(page);
      expect(await ask(page, "Jaki plan?")).toEqual({ ok: true, text: expect.stringContaining(text) });
      expect(server.calls).toHaveLength(2);
    });

  test("tells an expired sign-in, a limit and a foreign tool apart", async ({ page, claude }) => {
    await ready(page);
    expect(await check(page)).toBe("ready");
    expect(await check(page, "chatgpt")).toBe("missing");
    expect(await ask(page, "limit")).toEqual({ ok: false, reason: "limit", text: "" });
    expect(await ask(page, "foreign wait")).toEqual({ ok: false, reason: "failed", text: "" });
    await expect.poll(() => running(claude)).toEqual([]);
    claude.state("expired");
    expect(await check(page)).toBe("signed-out");
    expect(await ask(page, "Jaki plan?")).toEqual({ ok: false, reason: "signed-out", text: "" });
    claude.state("signed-out");
    expect(await page.evaluate(() => (window as unknown as AiWindow).rhytmDesktop.ai.signIn("claude"))).toBe("ready");
  });

  test.describe("without Claude Code", () => {
    test.use({ installed: false });
    test("says that it is missing", async ({ page }) => {
      await ready(page);
      expect(await check(page)).toBe("missing");
      expect(await page.evaluate(() => (window as unknown as AiWindow).rhytmDesktop.ai.signIn("claude"))).toBe("missing");
      expect(await ask(page, "Jaki plan?")).toEqual({ ok: false, reason: "missing", text: "" });
    });
  });

  test("stops when asked, but not when the window hides", async ({ app, page, claude }) => {
    await beginAndWait(page, claude);
    await closeWindow(app);
    expect(await visible(app)).toBe(false);
    await page.waitForTimeout(500);
    expect(running(claude)).toHaveLength(2);
    await page.evaluate(() => (window as unknown as AiWindow).rhytmDesktop.ai.stop());
    await expect.poll(() => running(claude)).toEqual([]);
    await expect.poll(() => page.evaluate(() => (window as unknown as AiWindow).end)).toEqual({ ok: false, reason: "stopped", text: "Zaraz" });
  });

  const endings: [string, (app: ElectronApplication, page: Page) => Promise<unknown>][] = [
    ["a reload", (_app, page) => page.reload()],
    ["a crash of the page", (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer())],
    ["the end of the program", (app) => exit(app)],
    ["„Zakończ”", (app) => app.evaluate(({ app }) => app.quit()).catch(() => {})],
  ];
  for (const [name, happen] of endings)
    test(`ends Claude with ${name}`, async ({ app, page, claude }) => {
      await beginAndWait(page, claude);
      await happen(app, page);
      await expect.poll(() => running(claude)).toEqual([]);
    });

  test("keeps the question when only the address changes", async ({ page, claude }) => {
    await beginAndWait(page, claude);
    await page.evaluate(() => history.pushState(null, "", "/asystent"));
    await page.waitForTimeout(300);
    expect(running(claude)).toHaveLength(2);
  });

  test("gives Claude the files of the question and writes them nowhere", async ({ page, claude, userData }) => {
    await ready(page);
    expect(await page.evaluate(() => (window as unknown as AiWindow).rhytmDesktop.ai.files)).toBe(true);
    const files = [{ name: "notatki.txt", type: "text/plain" as const, data: "kolokwium w środę" }, { name: "a.pdf", type: "application/pdf" as const, data: Buffer.from("%PDF-1.4 secret").toString("base64") }];
    expect(await page.evaluate(([messageId, files]) => (window as unknown as AiWindow).rhytmDesktop.ai.ask({ ai: "claude", messageId, text: "Co to?", history: [], files }), [ID, files] as const)).toEqual({ ok: true, text: "OK" });
    const [run] = claude.runs();
    expect(run.files).toEqual([
      { type: "document", title: "notatki.txt", source: { type: "text", media_type: "text/plain", data: "kolokwium w środę" } },
      { type: "document", title: "a.pdf", source: { type: "base64", media_type: "application/pdf", data: files[1].data } },
    ]);
    expect(run.args.join(" ")).not.toContain("kolokwium");
    // `runs` is what the pretended Claude writes down for this test
    for (const entry of readdirSync(userData, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.name === "runs") continue;
      let content = "";
      try {
        content = readFileSync(path.join(entry.parentPath, entry.name), "utf8");
      } catch {
        // Chromium keeps some of its files locked
      }
      expect(content, entry.name).not.toContain("kolokwium");
    }
  });

  test("refuses bad values from the page", async ({ page, claude }) => {
    await ready(page);
    const good = { ai: "claude", messageId: ID, text: "Jaki plan?", history: [] };
    const refused = await page.evaluate(async (good) => {
      const { ai } = (window as unknown as AiWindow).rhytmDesktop as unknown as { ai: Record<string, (value?: unknown) => Promise<unknown>> };
      const questions = [undefined, { ...good, ai: "C:/evil.exe" }, { ...good, messageId: "1" }, { ...good, text: "a".repeat(8001) }, { ...good, history: [{ role: "system", text: "a" }] }, { ...good, files: ["C:/Windows/win.ini"] }, { ...good, files: [{ name: "a.pdf", type: "application/pdf", data: "AAAA" }] }];
      const calls = [...questions.map((question) => ai.ask(question)), ai.check("cmd.exe"), ai.signIn({ ai: "claude" })];
      return (await Promise.allSettled(calls)).map(({ status }) => status);
    }, good);
    expect(refused).toEqual(Array(9).fill("rejected"));
    expect(claude.runs()).toEqual([]);
  });
});
