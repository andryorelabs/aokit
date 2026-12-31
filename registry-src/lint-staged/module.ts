import { defineModule } from "@aokit/module";

export default defineModule({
  name: "lint-staged",
  version: "1.0.3",
  description: "Runs linters and formatters on staged files only.",
  provides: [{ capability: "staged-checks", cardinality: { max: 1 } }],
  requires: ["git-hooks", "lint", "format"],
  files: [
    { from: "files/pre-commit", to: ".husky/pre-commit", target: "root", ownership: "managed" },
    {
      from: "files/lintstagedrc.json",
      to: ".lintstagedrc.json",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "lint-staged": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## lint-staged\n\n- The pre-commit hook formats and lints staged files only. When it fails, fix the reported file, `git add` it and commit again.\n",
    },
  ],
});
