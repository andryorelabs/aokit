import { defineModule } from "@aokit/module";

export default defineModule({
  name: "vitest-react",
  version: "1.0.2",
  description: "React component testing with Vitest and Testing Library.",
  requires: ["web:react", "test-runner:vitest"],
  files: [
    {
      from: "files/vitest.react.config.ts",
      to: "vitest.react.config.ts",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/greeting.dom-test.tsx",
      to: "src/greeting.dom-test.tsx",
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
      "happy-dom": { range: "catalog", target: "web" },
      playwright: { range: "catalog", target: "web" },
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
        "\n## vitest-react\n\n- `bun run test:react` runs the React tests; install the browser once with `bunx playwright install chromium`.\n- Name a happy-dom test `*.dom-test.tsx` and a real-browser test `*.browser-test.tsx`, or `test:react` skips it.\n",
    },
    {
      op: "mergeJson",
      target: "web",
      file: "package.json",
      value: { scripts: { "test:react": "vitest run -c vitest.react.config.ts" } },
    },
  ],
});
