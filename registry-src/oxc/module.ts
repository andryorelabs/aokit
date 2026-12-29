import { defineModule } from "@aokit/module";

export default defineModule({
  name: "oxc",
  version: "1.4.0",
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
        "\n## oxc\n\nOxc provides linting (Oxlint) and formatting (Oxfmt) for this Project.\n\nCommands:\n\n- `bun run lint`: run Oxlint with the shared config and type-aware rules (powered by `oxlint-tsgolint`); a warning fails it.\n- `bun run lint:fix`: the same lint, applying the safe fixes.\n- `bun run format:check`: fail when a file is not formatted, without writing.\n- `bun run format:write`: format the Project with Oxfmt.\n\nKey files:\n\n- `.oxlintrc.json`: the shared lint baseline and ignore patterns, in the config Target. Fix violations; never disable a rule without a ` -- reason`.\n- `oxlint-plugin.ts`: the baseline rules no built-in plugin has (disable reasons, awaited async matchers, no `.only` from `bun:test`), loaded as the `local` jsPlugin.\n- `.oxfmtrc.json`: formatter options, at the Project root.\n",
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
  ],
});
