import { defineModule } from "@aokit/module";

export default defineModule({
  name: "playwright",
  version: "1.1.0",
  description: "End-to-end browser tests with Playwright.",
  provides: [{ capability: "e2e", cardinality: { max: 1 } }],
  requires: ["web"],
  files: [
    {
      from: "files/playwright.next.config.ts",
      to: "playwright.config.ts",
      target: "root",
      ownership: "seed",
      when: "web:app-router",
    },
    {
      from: "files/playwright.vite.config.ts",
      to: "playwright.config.ts",
      target: "root",
      ownership: "seed",
      when: "web:spa",
    },
    {
      from: "files/playwright.astro.config.ts",
      to: "playwright.config.ts",
      target: "root",
      ownership: "seed",
      when: "web:static",
      unless: "web:spa",
    },
    { from: "files/smoke.e2e.ts", to: "e2e/smoke.e2e.ts", target: "root", ownership: "seed" },
  ],
  deps: {
    devDependencies: {
      "@playwright/test": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## playwright\n\nPlaywright runs the end-to-end tests against the dev server.\n\nCommands:\n\n- `bun run test:e2e`: run every `e2e/*.e2e.ts` spec.\n\nKey files:\n\n- `playwright.config.ts`: browsers and the dev server on the web base's own port; set `PLAYWRIGHT_BASE_URL` to use another URL.\n- `e2e/smoke.e2e.ts`: a starter spec, yours to replace.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "test:e2e": "playwright test" } },
    },
  ],
});
