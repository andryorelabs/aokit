import { defineModule } from "@aokit/module";

export default defineModule({
  name: "knip",
  version: "1.2.1",
  description: "Finds unused files, exports and dependencies with Knip.",
  provides: [{ capability: "unused-code", cardinality: { max: 1 } }],
  requires: ["ext:lint.ignores@^1"],
  deps: {
    devDependencies: {
      knip: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## knip\n\n- `bun run knip` reports unused files, exports and dependencies. Fix a finding by deleting the unused code; `bun run knip --fix` removes unused exports and dependencies, so review its diff.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { knip: "knip" } },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { $schema: "https://unpkg.com/knip@6/schema.json", ignore: ["knip-report/**"] },
    },
    {
      op: "mergeJson",
      extensionPoint: "lint.ignores",
      range: "^1",
      value: ["knip-report/**"],
    },
  ],
});
