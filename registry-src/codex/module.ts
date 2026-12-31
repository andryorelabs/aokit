import { defineModule } from "@aokit/module";

export default defineModule({
  name: "codex",
  version: "1.0.0",
  description: "Codex support: a copy of every project skill in `.agents/skills/`.",
  provides: [{ capability: "agent:codex", cardinality: { max: 1 } }],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## codex\n\nCodex reads project skills from `.agents/skills/`, a copy of `.claude/skills/`.\n",
    },
  ],
});
