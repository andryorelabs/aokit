import { defineModule } from "@aokit/module";

export default defineModule({
  name: "vitest",
  version: "1.1.3",
  description: "Unit tests with Vitest.",
  provides: [
    { capability: "test-runner", cardinality: { max: 1 } },
    { capability: "test-runner:vitest", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/vitest.config.ts", to: "vitest.config.ts", target: "root", ownership: "seed" },
    { from: "files/smoke.test.ts", to: "tests/smoke.test.ts", target: "root", ownership: "seed" },
  ],
  deps: {
    devDependencies: {
      "@vitest/coverage-v8": { range: "catalog" },
      vitest: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "vitest",
      content: "coverage\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## vitest\n\n- `bun run test` runs the unit tests once.\n- `bun run test:coverage` runs them with V8 coverage.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { test: "vitest run", "test:coverage": "vitest run --coverage" } },
    },
  ],
});
