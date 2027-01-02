import { DurableObject } from "cloudflare:workers";

import { forwardRequest, redirectToHttps } from "./forward.mjs";

const PORT = 3000;
const SLEEP_AFTER_MS = 10 * 60 * 1000;
// The longest request of the app (/api/mcp) takes up to 170 s
const DRAIN_MS = 170 * 1000;
const SIGTERM = 15;

// Set as secrets of the Worker. Missing ones are left out, and the app treats them as not configured.
const APP_VARIABLES = ["SUPABASE_SECRET_KEY", "RECOVERY_COOKIE_SECRET", "CRON_SECRET", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "MCP_ENABLED", "MCP_SECRET", "DESKTOP_AI_ENABLED", "ABOUT_PERSON_ENABLED", "GEO_USER_AGENT"];

export class WebApp extends DurableObject {
  starting;

  async fetch(request) {
    if (!this.isReady || !this.ctx.container.running) {
      // Requests that arrive together share one start
      this.starting ??= this.start().finally(() => { this.starting = undefined; });
      try {
        await this.starting;
      } catch (error) {
        console.error("The app did not start", error);
        return new Response("Aplikacja jest chwilowo niedostępna. Odśwież stronę za chwilę.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "10" } });
      }
    }
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  async start() {
    const { container } = this.ctx;
    this.isReady = false;
    // A container outlives a deploy and keeps the old image and secrets, so another version replaces it
    const version = this.env.VERSION?.id || "local";
    if (container.running && (await container.inspect())?.labels.version !== version) await this.stopOldVersion();
    if (!container.running) {
      container.start({
        image: container.images.web,
        instance: "basic",
        enableInternet: true,
        env: Object.fromEntries(APP_VARIABLES.filter((name) => this.env[name]).map((name) => [name, this.env[name]])),
        labels: { version },
      });
      container.monitor().catch((error) => console.error("Container stopped", error));
    }
    await container.setInactivityTimeout(SLEEP_AFTER_MS);
    await this.waitForPort();
    this.isReady = true;
  }

  // On SIGTERM Next.js finishes the work in progress and exits, so an idle app stops at once
  async stopOldVersion() {
    const { container } = this.ctx;
    container.signal(SIGTERM);
    await Promise.race([container.monitor().catch(() => {}), scheduler.wait(DRAIN_MS)]);
    if (container.running) await container.destroy();
  }

  async waitForPort() {
    let lastError;
    for (let attempt = 0; attempt < 150 && this.ctx.container.running; attempt++) {
      try {
        // A static file, so it does not touch the database
        const response = await this.ctx.container.getTcpPort(PORT).fetch("http://container/sw.js", { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        return;
      } catch (error) {
        lastError = error;
        await scheduler.wait(200);
      }
    }
    throw new Error("No answer from the container", { cause: lastError });
  }
}

const worker = {
  fetch(request, env) {
    // The container runs only in the EU. `wrangler dev` does not know jurisdictions, so it alone sets LOCAL.
    const isLocal = env.LOCAL === "1";
    const redirect = isLocal ? null : redirectToHttps(request);
    if (redirect) return redirect;
    const apps = isLocal ? env.WEB_APP : env.WEB_APP.jurisdiction("eu");
    // One container for everyone, because Next.js keeps its cache in memory
    return apps.getByName("web").fetch(forwardRequest(request));
  },

  // Only production has a schedule. It keeps the container awake, starts it again after a failure and brings in a new version.
  async scheduled(_event, env) {
    const response = await env.WEB_APP.jurisdiction("eu").getByName("web").fetch("http://container/sw.js");
    await response.body?.cancel();
    if (!response.ok) throw new Error(`The app answered ${response.status}`);
  },
};

export default worker;
