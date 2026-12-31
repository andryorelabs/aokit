import { defineModule } from "@aokit/module";

const seed = (name: string, to: string) => ({
  from: `files/${name}`,
  to,
  target: "root" as const,
  ownership: "seed" as const,
});

export default defineModule({
  name: "repo-docs",
  version: "1.1.1",
  description:
    "Repository docs: contributing guide, code of conduct, governance, code owners, editor and git blame settings.",
  provides: [{ capability: "repo-docs", cardinality: { max: 1 } }],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    seed("CODE_OF_CONDUCT.md", "CODE_OF_CONDUCT.md"),
    seed("CONTRIBUTING.md", "CONTRIBUTING.md"),
    seed("GOVERNANCE.md", "GOVERNANCE.md"),
    seed("CODEOWNERS", ".github/CODEOWNERS"),
    seed("editorconfig", ".editorconfig"),
    seed("git-blame-ignore-revs", ".git-blame-ignore-revs"),
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## repo-docs\n\n- The community and repository files are seeds: you own them and may edit them.\n- Add each formatting-only commit to `.git-blame-ignore-revs`.\n",
    },
  ],
});
