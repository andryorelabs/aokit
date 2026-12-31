import { defineModule } from "@aokit/module";

export default defineModule({
  name: "adr-docs",
  version: "1.2.0",
  description: "Architecture Decision Records: a docs/adr folder with a template and an index.",
  provides: [{ capability: "docs:adr", cardinality: { max: 1 } }],
  files: [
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
        "\n## adr-docs\n\nArchitecture decisions live in `docs/adr/`, and project terms in `GLOSSARY.md`.\n\nKey files:\n\n- `docs/adr/README.md`: the ADR index; add a row for every new ADR.\n- `docs/adr/0000-template.md`: copy it as `NNNN-kebab-title.md`.\n- `GLOSSARY.md`: the project vocabulary; use these terms in code and docs.\n- `.claude/skills/add-adr/SKILL.md`: how to write an ADR.\n",
    },
  ],
});
