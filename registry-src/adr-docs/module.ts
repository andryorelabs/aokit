import { defineModule } from "@aokit/module";

export default defineModule({
  name: "adr-docs",
  version: "1.2.0",
  description: "Architecture Decision Records: a docs/adr folder with a template and an index.",
  provides: [{ capability: "docs:adr", cardinality: { max: 1 } }],
  files: [
    { from: "files/docs/README.md", to: "docs/README.md", target: "root", ownership: "managed" },
    {
      from: "files/scripts/docs-index.ts",
      to: "scripts/docs/docs-index.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts.tsconfig.json",
      to: "scripts/docs/tsconfig.json",
      target: "root",
      ownership: "seed",
    },
    { from: "files/adr/README.md", to: "docs/adr/README.md", target: "root", ownership: "seed" },
    {
      from: "files/adr/template.md",
      to: "docs/adr/0000-template.md",
      target: "root",
      ownership: "seed",
    },
    { from: "files/GLOSSARY.md", to: "GLOSSARY.md", target: "root", ownership: "seed" },
    {
      from: "files/skill/add-adr.md",
      to: ".claude/skills/add-adr/SKILL.md",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/test/support/adr-problems.ts",
      to: "tests/support/adr-problems.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner",
    },
    {
      from: "files/test/support/vitest.tsconfig.json",
      to: "tests/support/tsconfig.json",
      target: "root",
      ownership: "seed",
      when: "test-runner:vitest",
    },
    {
      from: "files/test/bun.ts",
      to: "tests/adr-docs.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:bun",
    },
    {
      from: "files/test/vitest.ts",
      to: "tests/adr-docs.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:vitest",
    },
  ],
  deps: {
    devDependencies: {
      "@types/bun": { range: "catalog", target: "root" },
      "@types/node": { range: "catalog", target: "root", when: "test-runner:vitest" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## adr-docs\n\n- Read the ADRs in `docs/adr/` that touch your area; flag a contradiction instead of overriding it.\n- A new ADR copies `docs/adr/0000-template.md` to `NNNN-kebab-title.md` and gets a row in `docs/adr/README.md`.\n- Use the terms of `GLOSSARY.md` in code and docs.\n- Link every new file under `docs/` from `docs/README.md` or an index it reaches; `bun run lint:docs-index` checks it.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "lint:docs-index": "bun scripts/docs/docs-index.ts" } },
    },
  ],
  extensionPoints: [
    {
      name: "docs.index",
      version: "1.0.0",
      target: "root",
      kind: "region",
      anchor: "index",
      file: "docs/README.md",
    },
  ],
});
