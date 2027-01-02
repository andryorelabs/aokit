import { defineModule } from "@aokit/module";

export default defineModule({
  name: "commitlint",
  version: "1.1.1",
  description: "Conventional commit message linting with commitlint.",
  provides: [{ capability: "commit-lint", cardinality: { max: 1 } }],
  requires: ["git-hooks"],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    {
      from: "files/commit-msg",
      to: ".husky/commit-msg",
      target: "root",
      ownership: "managed",
      unless: "git-hooks:lefthook",
    },
    {
      from: "files/commitlint.config.mjs",
      to: "commitlint.config.mjs",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts/lint-commits.ts",
      to: "scripts/lint-commits.ts",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "@commitlint/cli": { range: "catalog" },
      "@commitlint/config-conventional": { range: "catalog" },
      "@types/bun": { range: "catalog", target: "root" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## commitlint\n\nCommit messages follow Conventional Commits, and the `commit-msg` hook rejects others.\n\n`bun run lint:commits` checks the commits since the merge base with `origin/{{trunk}}`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "lint:commits": "bun scripts/lint-commits.ts {{trunk}}" } },
    },
  ],
});
