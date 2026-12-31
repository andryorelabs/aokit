import { defineModule } from "@aokit/module";

const agentDocs = ["codebase", "domain", "emet", "issue-tracker", "triage-labels"] as const;

export default defineModule({
  name: "emet",
  version: "1.0.0",
  description: "Config and agent docs for the emet pipeline, set up for the Project's tracker.",
  provides: [{ capability: "agent:emet", cardinality: { max: 1 } }],
  answers: {
    tracker: {
      type: "select",
      message: "Issue tracker that emet works with",
      choices: ["linear", "github"],
      default: "github",
    },
    ticketPrefix: {
      type: "string",
      message: "Ticket id prefix, such as APP in APP-12",
      default: "APP",
    },
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    {
      from: "files/emet.config.json",
      to: "emet.config.json",
      target: "root",
      ownership: "seed",
    },
    ...agentDocs.map((name) => ({
      from: `files/docs/${name}.md`,
      to: `docs/agents/${name}.md`,
      target: "root" as const,
      ownership: "seed" as const,
    })),
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## emet\n\n- The pipeline reads `emet.config.json`; read `docs/agents/emet.md` before a run.\n- Tickets live in {{tracker}}: follow `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "emet",
      content: ".emet/\n.claude/worktrees/\n",
    },
    {
      op: "appendRegion",
      extensionPoint: "docs.index",
      range: "^1.0.0",
      region: "docs-index",
      when: "docs:adr",
      content:
        "\n- Agent docs: [emet](agents/emet.md), [issue tracker](agents/issue-tracker.md), [triage labels](agents/triage-labels.md), [domain](agents/domain.md) and [codebase map](agents/codebase.md).\n",
    },
  ],
});
