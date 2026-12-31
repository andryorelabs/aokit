import { defineModule } from "@aokit/module";

export default defineModule({
  name: "husky",
  version: "1.1.0",
  description: "Git hooks managed with Husky.",
  provides: [{ capability: "git-hooks", cardinality: { max: 1 } }],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    { from: "files/pre-push", to: ".husky/pre-push", target: "root", ownership: "managed" },
    {
      from: "files/scripts/pre-push.ts",
      to: "scripts/pre-push.ts",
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
      husky: { range: "catalog" },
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
        "\n## husky\n\nHusky runs the Git hooks in `.husky/`, installed by the `prepare` script.\n\n`pre-push` refuses pushes to `main` or the trunk (`{{trunk}}`) and badly named branches, then runs `typecheck` and `format:check` where those scripts exist. Its rules are in `scripts/pre-push.ts`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { prepare: "husky" } },
    },
  ],
});
