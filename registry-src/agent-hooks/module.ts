import { defineModule } from "@aokit/module";

const settingsFile = { target: "root", file: ".claude/settings.json" } as const;

const scripts = ["format-on-edit.ts", "typecheck-on-stop.ts"] as const;

function hook(script: (typeof scripts)[number]) {
  return { type: "command", command: `bun "$CLAUDE_PROJECT_DIR/scripts/agents/${script}"` };
}

export default defineModule({
  name: "agent-hooks",
  version: "1.0.0",
  description: "Claude Code hooks: format edited files and typecheck before the agent stops.",
  requires: ["agent:claude-setup"],
  files: scripts.map((script) => ({
    from: `files/scripts/${script}`,
    to: `scripts/agents/${script}`,
    target: "root",
    ownership: "managed",
  })),
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## agent-hooks\n\nHooks in `.claude/settings.json` format each edited file with Oxfmt, when installed, and run the `typecheck` and `*:typecheck` scripts before the agent stops, when a TypeScript file has uncommitted changes. A failure returns the agent to work once.\n",
    },
    {
      op: "mergeJson",
      ...settingsFile,
      value: {
        hooks: {
          PostToolUse: [{ matcher: "Edit|Write", hooks: [hook("format-on-edit.ts")] }],
          Stop: [{ hooks: [hook("typecheck-on-stop.ts")] }],
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      when: "unused-code",
      value: { ignore: scripts.map((script) => `scripts/agents/${script}`) },
    },
  ],
});
