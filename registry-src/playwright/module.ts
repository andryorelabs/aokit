import { defineModule } from "@aokit/module";

export default defineModule({
  name: "playwright",
  version: "1.2.0",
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
    { from: "files/e2e/server.ts", to: "e2e/server.ts", target: "root", ownership: "managed" },
    { from: "files/e2e/fixtures.ts", to: "e2e/fixtures.ts", target: "root", ownership: "managed" },
    {
      from: "files/e2e/browser-problems.ts",
      to: "e2e/browser-problems.ts",
      target: "root",
      ownership: "managed",
    },
    { from: "files/e2e/allowlist.ts", to: "e2e/allowlist.ts", target: "root", ownership: "seed" },
    { from: "files/e2e/smoke.e2e.ts", to: "e2e/smoke.e2e.ts", target: "root", ownership: "seed" },
    {
      from: "files/scripts.tsconfig.json",
      to: "scripts/e2e/tsconfig.json",
      target: "root",
      ownership: "seed",
    },
    {
      from: "files/scripts/e2e/lint-quarantine.ts",
      to: "scripts/e2e/lint-quarantine.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts/e2e/flaky-summary.ts",
      to: "scripts/e2e/flaky-summary.ts",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "@playwright/test": { range: "catalog" },
      "@types/bun": { range: "catalog", target: "root" },
      "@types/node": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "playwright",
      content: "test-results\nplaywright-report\nblob-report\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## playwright\n\n`bun run test:e2e` runs every `e2e/*.e2e.ts` spec; with `CI` set it tests the production build.\nImport `test` and `expect` from `e2e/fixtures.ts`, so browser errors fail the test.\nAllow a known one in `e2e/allowlist.ts`, with a reason.\nQuarantine a flaky test with the tag `@quarantine:<ticket>:<YYYY-MM-DD>`; `test:e2e:quarantine` runs only those.\n`lint:quarantine` fails on a bad or past date. `e2e:flaky` lists the flaky tests of the last CI run.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "test:e2e": "playwright test --grep-invert @quarantine",
          "test:e2e:quarantine": "playwright test --grep @quarantine --pass-with-no-tests",
          "lint:quarantine": "bun scripts/e2e/lint-quarantine.ts",
          "e2e:flaky": "bun scripts/e2e/flaky-summary.ts",
        },
      },
    },
  ],
  extensionPoints: [
    {
      name: "e2e.server",
      version: "1.0.0",
      target: "root",
      kind: "object",
      anchor: "contributedServer",
      file: "e2e/server.ts",
    },
  ],
});
