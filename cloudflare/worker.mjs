import { DurableObject } from "cloudflare:workers";

import { forwardRequest } from "./forward.mjs";

const PORT = 3000;
const SLEEP_AFTER_MS = 10 * 60 * 1000;

// Set as secrets of the Worker. Missing ones are left out, and the app treats them as not configured.
const APP_VARIABLES = ["SUPABASE_SECRET_KEY", "RECOVERY_COOKIE_SECRET", "CRON_SECRET", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "MCP_ENABLED", "MCP_SECRET", "GEO_USER_AGENT"];

export class WebApp extends DurableObject {
  starting;

  async fetch(request) {
    if (!this.isReady || !this.ctx.container.running) {
      // Requests that arrive together share one start
      this.starting ??= this.start().finally(() => { this.starting = undefined; });
      await this.starting;
    }
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  async start() {
    const { container } = this.ctx;
    this.isReady = false;
    // A container outlives a deploy and keeps the old image and secrets, so another version replaces it
    const version = this.env.VERSION?.id || "local";
    if (container.running && (await container.inspect())?.labels.version !== version) await container.destroy();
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

  async waitForPort() {
    let lastError;
    for (let attempt = 0; attempt < 150; attempt++) {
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
    throw new Error("The app did not start", { cause: lastError });
  }
}

const worker = {
  fetch(request, env) {
    // The container runs only in the EU. `wrangler dev` does not know jurisdictions, so it alone sets LOCAL.
    const apps = env.LOCAL === "1" ? env.WEB_APP : env.WEB_APP.jurisdiction("eu");
    // One container for everyone, because Next.js keeps its cache in memory
    return apps.getByName("web").fetch(forwardRequest(request));
  },
};

export default worker;
