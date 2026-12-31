import { defineModule } from "@aokit/module";

export default defineModule({
  name: "release-skills",
  version: "1.2.0",
  description:
    "The cut-release Claude skill, a release runbook and a seed changelog: how to cut and verify a release.",
  provides: [{ capability: "docs:release", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/cut-release.md",
      to: ".claude/skills/cut-release/SKILL.md",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/how-to/README.md",
      to: "docs/how-to/README.md",
      target: "root",
      ownership: "seed",
    },
    {
      from: "files/how-to/cut-a-release.md",
      to: "docs/how-to/cut-a-release.md",
      target: "root",
      ownership: "seed",
    },
    { from: "files/CHANGELOG.md", to: "CHANGELOG.md", target: "root", ownership: "seed" },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## release-skills\n\n- Release through the `cut-release` skill; project steps belong in `docs/how-to/cut-a-release.md`.\n- Record every user-facing change under `[Unreleased]` in `CHANGELOG.md`.\n",
    },
    {
      op: "appendRegion",
      extensionPoint: "docs.index",
      range: "^1.0.0",
      region: "docs-index",
      when: "docs:adr",
      content:
        "\n- [How-to guides](how-to/README.md): task recipes, including cutting a release.\n",
    },
  ],
});
