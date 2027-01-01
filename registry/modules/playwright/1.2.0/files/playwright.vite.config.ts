import { defineConfig, devices } from "@playwright/test";

import { contributedServer } from "./e2e/server";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173";
const isCI = Boolean(process.env.CI);
const readyPath = contributedServer.server?.readyPath ?? "/";
const productionCommand =
  contributedServer.server?.command ?? "bun run build && bun run preview --port 5173 --strictPort";

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [
        ["html", { open: "never" }],
        ["github"],
        ["json", { outputFile: "test-results/results.json" }],
      ]
    : "list",
  use: { baseURL, trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: isCI ? productionCommand : "bun run dev",
    url: `${baseURL.replace(/\/$/u, "")}${readyPath}`,
    reuseExistingServer: !isCI,
    timeout: isCI ? 120_000 : 60_000,
  },
});
