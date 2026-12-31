import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: ".", outputDir: "../test-results/artifacts", workers: 1, retries: 0, timeout: 240_000, reporter: "list", use: { baseURL: "http://localhost:3000", viewport: { width: 1440, height: 900 }, actionTimeout: 20_000 } });
