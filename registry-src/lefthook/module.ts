import { defineModule } from "@aokit/module";

export default defineModule({
  name: "lefthook",
  version: "1.0.0",
  description: "Git hooks managed with lefthook.",
  provides: [
    { capability: "git-hooks", cardinality: { max: 1 } },
    { capability: "staged-checks", cardinality: { max: 1 } },
    { capability: "git-hooks:lefthook", cardinality: { max: 1 } },
  ],
  requires: ["lint", "format"],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    { from: "files/lefthook.yml", to: "lefthook.yml", target: "root", ownership: "managed" },
    {
      from: "files/scripts/pre-push.ts",
      to: "scripts/pre-push.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts/prepare.ts",
      to: "scripts/prepare.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts.tsconfig.json",
      to: "scripts/tsconfig.json",
      target: "root",
      ownership: "seed",
    },
  ],
  deps: {
    devDependencies: {
      lefthook: { range: "catalog" },
      "@types/bun": { range: "catalog", target: "root" },
    },
  },
  ops: [
    {
      op: "mergeYaml",
      target: "root",
      file: "lefthook.yml",
      when: "commit-lint",
      value: {
        "commit-msg": {
          jobs: [{ name: "commitlint", run: "bun x --no-install commitlint --edit {1}" }],
        },
      },
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## lefthook\n\n- lefthook runs the Git hooks in `lefthook.yml`. The `prepare` script installs them and keeps a custom `core.hooksPath`.\n- `pre-push` refuses pushes to `main` or the trunk (`{{trunk}}`) and badly named branches, then runs `typecheck` and `format:check` where those scripts exist. Its rules are in `scripts/pre-push.ts`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { prepare: "bun scripts/prepare.ts" } },
    },
  ],
});
