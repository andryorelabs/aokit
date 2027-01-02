import { defineModule } from "@aokit/module";

export default defineModule({
  name: "oxc",
  version: "1.6.0",
  description: "Oxlint linting and Oxfmt formatting.",
  provides: [
    { capability: "lint", cardinality: { max: 1 } },
    { capability: "format", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/oxlintrc.json", to: ".oxlintrc.json", target: "config", ownership: "managed" },
    {
      from: "files/oxlint-plugin.ts",
      to: "oxlint-plugin.ts",
      target: "config",
      ownership: "managed",
    },
    { from: "files/oxfmtrc.json", to: ".oxfmtrc.json", target: "root", ownership: "managed" },
  ],
  deps: {
    devDependencies: {
      oxlint: { range: "catalog", pinGroup: "oxc" },
      oxfmt: { range: "catalog", pinGroup: "oxc" },
      "oxlint-tsgolint": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## oxc\n\n- `bun run lint` (Oxlint, type-aware; a warning fails it) and `bun run lint:fix` (applies safe fixes).\n- `bun run format:check` and `bun run format:write` (Oxfmt).\n- Fix lint violations; never disable a rule without naming it and adding a ` -- reason`.\n- Comments are TSDoc blocks or tool directives only.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          lint: 'oxlint --type-aware --deny-warnings --ignore-pattern "**/node_modules/**" --ignore-pattern "**/generated/**" -c {{target:config}}/.oxlintrc.json',
          "lint:fix":
            'oxlint --type-aware --fix --ignore-pattern "**/node_modules/**" --ignore-pattern "**/generated/**" -c {{target:config}}/.oxlintrc.json',
          "format:check": "oxfmt --check",
          "format:write": "oxfmt",
        },
      },
    },
  ],
  extensionPoints: [
    {
      name: "lint.ignores",
      version: "1.0.0",
      target: "config",
      kind: "json",
      anchor: "/ignorePatterns",
      file: ".oxlintrc.json",
    },
    {
      name: "lint.plugins",
      version: "1.0.0",
      target: "config",
      kind: "json",
      anchor: "/plugins",
      file: ".oxlintrc.json",
    },
    {
      name: "lint.js-plugins",
      version: "1.0.0",
      target: "config",
      kind: "json",
      anchor: "/jsPlugins",
      file: ".oxlintrc.json",
    },
    {
      name: "lint.rules",
      version: "1.0.0",
      target: "config",
      kind: "json",
      anchor: "/rules",
      file: ".oxlintrc.json",
    },
    {
      name: "lint.overrides",
      version: "1.0.0",
      target: "config",
      kind: "json",
      anchor: "/overrides",
      file: ".oxlintrc.json",
    },
  ],
});
