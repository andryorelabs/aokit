import { defineModule } from "@aokit/module";

export default defineModule({
  name: "eslint",
  version: "1.1.3",
  description: "ESLint companion that runs the rules Oxlint does not cover.",
  provides: [{ capability: "lint:companion", cardinality: "many" }],
  requires: ["lint", "ext:lint.ignores@^1"],
  files: [
    {
      from: "files/eslint.config.mjs.txt",
      to: "eslint.config.mjs",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      eslint: { range: "catalog" },
      "@eslint-community/eslint-plugin-eslint-comments": { range: "catalog" },
      "eslint-plugin-astro": { range: "catalog" },
      "eslint-plugin-jsdoc": { range: "catalog" },
      "eslint-plugin-unicorn": { range: "catalog" },
      "typescript-eslint": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## eslint\n\n- `bun run lint:eslint` covers `.astro` files and the type-aware rules Oxlint cannot run.\n- Fix findings with `bun run lint:eslint --fix`, then fix the rest in the code and rerun.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "lint:eslint": "eslint ." } },
    },
    {
      op: "mergeJson",
      extensionPoint: "lint.ignores",
      range: "^1",
      value: [".astro/**", "**/eslint.config.mjs"],
    },
  ],
  extensionPoints: [
    {
      name: "eslint.configs",
      version: "1.0.0",
      target: "root",
      kind: "region",
      anchor: "configs",
      file: "eslint.config.mjs",
    },
  ],
});
