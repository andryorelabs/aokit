import { defineModule } from "@aokit/module";

const managed = (from: string, to: string) => ({
  from: `files/${from}`,
  to,
  target: "root" as const,
  ownership: "managed" as const,
});

const seed = (from: string, to: string) => ({
  from: `files/${from}`,
  to,
  target: "root" as const,
  ownership: "seed" as const,
});

/** Adds the trunk to the push branches of a workflow; a union, so the default changes nothing. */
const pushOnTrunk = (workflow: string) => ({
  op: "mergeYaml" as const,
  target: "root" as const,
  file: `.github/workflows/${workflow}.yml`,
  value: { on: { push: { branches: ["{{trunk}}"] } } },
});

export default defineModule({
  name: "github-ci",
  version: "1.4.0",
  description:
    "GitHub Actions workflows for CI, commit and PR title linting, markdown link checks, security analysis and labels.",
  provides: [{ capability: "ci", cardinality: { max: 1 } }],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    managed("workflows/ci.yml", ".github/workflows/ci.yml"),
    managed("workflows/codeql.yml", ".github/workflows/codeql.yml"),
    managed("workflows/scorecard.yml", ".github/workflows/scorecard.yml"),
    managed("workflows/lint-pr.yml", ".github/workflows/lint-pr.yml"),
    managed("workflows/lint-workflows.yml", ".github/workflows/lint-workflows.yml"),
    managed("workflows/lint-docs.yml", ".github/workflows/lint-docs.yml"),
    managed("workflows/labels.yml", ".github/workflows/labels.yml"),
    managed("scripts/plan-layers.ts", "scripts/ci/plan-layers.ts"),
    managed("scripts/lint-docs.ts", "scripts/ci/lint-docs.ts"),
    seed("scripts.tsconfig.json", "scripts/ci/tsconfig.json"),
    seed("labels.yml", ".github/labels.yml"),
    seed("pull_request_template.md", ".github/PULL_REQUEST_TEMPLATE.md"),
    seed("issue-config.yml", ".github/ISSUE_TEMPLATE/config.yml"),
    seed("bug_report.yml", ".github/ISSUE_TEMPLATE/bug_report.yml"),
    seed("feature_request.yml", ".github/ISSUE_TEMPLATE/feature_request.yml"),
  ],
  deps: {
    devDependencies: {
      "@types/bun": { range: "catalog", target: "root" },
    },
  },
  ops: [
    pushOnTrunk("ci"),
    pushOnTrunk("codeql"),
    pushOnTrunk("lint-workflows"),
    pushOnTrunk("labels"),
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        '\n## github-ci\n\n- The required check "CI passed" covers `check`, `test`, `lint:commits` and each layer the root scripts have: `test:integration`, `test:browser`, `test:e2e`, `db:drift`.\n- Database layers start Postgres with `db:up`. No CI job gets secrets.\n- `bun run lint:docs` checks Markdown links and anchors offline, as CI does.\n- Pin every action by commit SHA. Pull request jobs run on `BLACKSMITH_RUNNER` when it is set.\n- Pushes to `main` and to the trunk `{{trunk}}` run CI.\n',
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "lint:docs": "bun scripts/ci/lint-docs.ts" } },
    },
  ],
});
