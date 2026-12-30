import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { _electron, test as base, type ElectronApplication, type Page } from "@playwright/test";

export const LINKS = {
  external: "https://example.com/a",
  lookalike: "https://127.0.0.1.example.com/",
  script: "javascript:document.title='hacked'",
  file: "file:///C:/Windows/win.ini",
  protocol: "ms-settings:privacy",
  redirect: "/redirect",
  "sign-in": "https://abc.supabase.co/auth/v1/authorize?provider=google",
};

const HOME = `<!doctype html><title>Home</title><h1>Home</h1>
${Object.entries(LINKS).map(([id, href]) => `<a id="${id}" href="${href}">${id}</a> <a id="${id}-new" target="_blank" href="${href}">${id} new</a>`).join("<br>")}
<a id="own-new" target="_blank" href="/second">own</a>
<a id="download" download="data.csv" href="/file">download</a>
<button id="export">export</button>
<form method="post" action="/sign-in"><button id="sign-in-form">sign in</button></form>
<script>window.unsaved = false; addEventListener("beforeunload", (e) => window.unsaved && e.preventDefault());
document.getElementById("export").onclick = () => {
  const url = URL.createObjectURL(new Blob(["a,b"]));
  Object.assign(document.createElement("a"), { href: url, download: "data.csv" }).click();
  URL.revokeObjectURL(url);
};</script>`;

export const INSTALLER = "new version";

export class Site {
  server: Server | null = null;
  port = 0;
  callbacks: string[] = [];
  userAgent = "";
  update = "";
  // What one test adds to the site
  route: ((request: IncomingMessage, response: ServerResponse) => boolean) | null = null;

  async start() {
    this.server = createServer((request, response) => {
      this.userAgent = request.headers["user-agent"] ?? "";
      if (this.route?.(request, response)) return;
      if (request.url?.startsWith("/auth/callback")) {
        this.callbacks.push(request.url);
        return response.writeHead(200, { "content-type": "text/html" }).end("<title>Signed in</title>");
      }
      if (request.url === "/logowanie?blad=oauth") return response.writeHead(200, { "content-type": "text/html" }).end("<title>Not signed in</title>");
      if (request.url === "/sign-in") return response.writeHead(303, { location: LINKS["sign-in"] }).end();
      if (request.url === "/redirect") return response.writeHead(302, { location: LINKS.external }).end();
      if (request.url?.startsWith("/latest.yml")) return response.end(this.update);
      if (request.url === "/Setup.exe") return response.end(INSTALLER);
      if (request.url === "/file") return response.writeHead(200, { "content-disposition": "attachment; filename=data.csv" }).end("a,b");
      response.writeHead(200, { "content-type": "text/html" }).end(request.url === "/second" ? "<title>Second</title>" : HOME);
    });
    await new Promise<void>((resolve) => this.server!.listen(this.port, "127.0.0.1", resolve));
    this.port = (this.server.address() as { port: number }).port;
  }

  async stop() {
    this.server?.closeAllConnections();
    await new Promise((resolve) => (this.server ? this.server.close(resolve) : resolve(null)));
    this.server = null;
  }
}

export const launch = (userData: string, site: Site, ...args: string[]) =>
  _electron.launch({
    args: ["-r", path.join(import.meta.dirname, "catch-tray-menu.cjs"), path.join(import.meta.dirname, ".."), `--user-data-dir=${userData}`, ...args],
    env: { ...process.env, HUMADAY_APP_URL: `http://127.0.0.1:${site.port}` } as Record<string, string>,
    timeout: 20_000,
  });

type Fixtures = { site: Site; app: ElectronApplication; page: Page; userData: string; online: boolean };

export const test = base.extend<Fixtures>({
  online: [true, { option: true }],
  site: async ({ online }, provide) => {
    const site = new Site();
    await site.start();
    if (!online) await site.stop();
    await provide(site);
    await site.stop();
  },
  userData: async ({}, provide) => {
    const folder = mkdtempSync(path.join(tmpdir(), "humaday-desktop-"));
    await provide(folder);
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  },
  app: async ({ site, userData }, provide) => {
    const app = await launch(userData, site, "--use-fake-device-for-media-stream");
    // Nothing may really open on this computer; the addresses are collected instead
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { opened });
      shell.openExternal = async (url) => void opened.push(url);
    });
    const program = app.process();
    await provide(app);
    // A test may have closed it already. The folder can go only after the process ends
    const ended = program.exitCode === null ? once(program, "exit") : null;
    await app.evaluate(({ app }) => app.exit()).catch(() => {});
    await ended;
  },
  page: async ({ app }, provide) => provide(await app.firstWindow()),
});

export const opened = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);

export const closeWindow = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
export const visible = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());

export async function exit(app: ElectronApplication) {
  const ended = once(app.process(), "exit");
  await app.evaluate(({ app }) => app.exit()).catch(() => {});
  await ended;
}
