import { defineModule } from "@aokit/module";

export default defineModule({
  name: "vitest-browser",
  version: "1.0.0",
  description: "React component tests in a real Chromium with Vitest browser mode.",
  provides: [{ capability: "test-runner:browser", cardinality: { max: 1 } }],
  requires: ["web:react"],
  conflicts: ["vitest-react"],
  files: [
    {
      from: "files/vitest.browser.config.ts",
      to: "vitest.browser.config.ts",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/vitest.browser.setup.ts",
      to: "vitest.browser.setup.ts",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/greeting.browser-test.tsx",
      to: "src/greeting.browser-test.tsx",
      target: "web",
      ownership: "seed",
    },
  ],
  deps: {
    devDependencies: {
      "@vitest/browser-playwright": { range: "catalog", target: "web" },
      playwright: { range: "catalog", target: "web" },
      vitest: { range: "catalog", target: "web" },
      "vitest-browser-react": { range: "catalog", target: "web" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## vitest-browser\n\n- `bun run test:browser` runs component tests in Chromium; install it once with `bunx playwright install chromium`.\n- Name them `*.browser-test.tsx`; the unit test command skips that suffix.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "test:browser": "bun run --cwd {{target:web}} vitest run -c vitest.browser.config.ts",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: {
        workspaces: {
          "{{target:web}}": {
            vitest: {
              config: ["vitest.config.ts", "vite.config.ts", "vitest.browser.config.ts"],
            },
          },
        },
      },
      when: "unused-code",
    },
  ],
});
