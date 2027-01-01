import { defineModule } from "@aokit/module";

export default defineModule({
  name: "bun-test",
  version: "1.3.0",
  description: "Unit tests with Bun's built-in test runner.",
  provides: [
    { capability: "test-runner", cardinality: { max: 1 } },
    { capability: "test-runner:bun", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/smoke.test.ts", to: "tests/smoke.test.ts", target: "root", ownership: "seed" },
    { from: "files/tsconfig.json", to: "tests/tsconfig.json", target: "root", ownership: "seed" },
    { from: "files/bunfig.template.toml", to: "bunfig.toml", target: "root", ownership: "managed" },
    { from: "files/setup.ts", to: "tests/setup.ts", target: "root", ownership: "seed" },
    {
      from: "files/coverage-exemptions.ts",
      to: "tests/coverage-exemptions.ts",
      target: "root",
      ownership: "seed",
    },
    {
      from: "files/support/untested-modules.ts",
      to: "tests/support/untested-modules.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/untested-modules.ts",
      to: "tests/untested-modules.test.ts",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "@types/bun": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## bun-test\n\nBun's test runner runs the unit tests; each source file needs 0.8 line and function coverage.\n\n- `bun run test`: tests and coverage, without `*.integration.test.ts`.\n- A `src/` module that no test imports needs a reason in `tests/coverage-exemptions.ts`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: { test: 'bun test --path-ignore-patterns "**/*.integration.test.ts"' },
      },
    },
  ],
});
