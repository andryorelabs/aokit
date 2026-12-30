import { defineModule } from "@aokit/module";

export default defineModule({
  name: "release-skills",
  version: "1.1.0",
  description:
    "The cut-release Claude skill and a seed changelog: how to cut and verify a release.",
  provides: [{ capability: "docs:release", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/cut-release.md",
      to: ".claude/skills/cut-release/SKILL.md",
      target: "root",
      ownership: "managed",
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
        "\n## release-skills\n\nThe release procedure is a project skill.\n\nSkills:\n\n- `.claude/skills/cut-release/SKILL.md`: how to cut and verify a release.\n\nKey files:\n\n- `CHANGELOG.md`: a seed you own; record changes under `[Unreleased]`.\n",
    },
  ],
});
