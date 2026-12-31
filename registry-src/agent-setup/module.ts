import { defineModule } from "@aokit/module";

const settingsFile = { target: "root", file: ".claude/settings.json" } as const;

/**
 * Deny rules for a push that names the branch, in the forms `<branch>`, `+<branch>`,
 * `<source>:<branch>` and `refs/heads/<branch>`, last or followed by more arguments. The wildcard
 * after `git push` also covers `--force` and its variants.
 */
function pushDenials(branch: string): string[] {
  return [" ", "+", ":", "/heads/"].flatMap((before) => [
    `Bash(git push *${before}${branch})`,
    `Bash(git push *${before}${branch} *)`,
  ]);
}

export default defineModule({
  name: "agent-setup",
  version: "1.0.0",
  description: "Claude Code deny rules for secrets and trunk pushes, and a guard for `rm`.",
  provides: [{ capability: "agent:claude-setup", cardinality: { max: 1 } }],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    {
      from: "files/scripts/delete-guard.ts",
      to: "scripts/agents/delete-guard.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts/lint-agents.ts",
      to: "scripts/agents/lint-agents.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/scripts.tsconfig.json",
      to: "scripts/agents/tsconfig.json",
      target: "root",
      ownership: "seed",
    },
  ],
  deps: {
    devDependencies: {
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
        "\n## agent-setup\n\n`.claude/settings.json` denies reading `.env` files (not `.env.example`) and pushing to `main` or the trunk (`{{trunk}}`). A hook asks before any `rm` that is not a plain list of literal paths inside the Project or the temp directory.\n\nThese rules reduce mistakes. They are not a security boundary: the same action written another way is not caught.\n\n`bun run lint:agents` fails when `CLAUDE.md` holds more than `@AGENTS.md` or a registered hook script is missing.\n",
    },
    {
      op: "mergeJson",
      ...settingsFile,
      value: {
        permissions: {
          deny: ["Read(.env)", "Read(.env.*)", "Read(!.env.example)", ...pushDenials("main")],
        },
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [
                {
                  type: "command",
                  if: "Bash(rm *)",
                  command: 'bun "$CLAUDE_PROJECT_DIR/scripts/agents/delete-guard.ts"',
                },
              ],
            },
          ],
        },
      },
    },
    {
      op: "mergeJson",
      ...settingsFile,
      value: { permissions: { deny: pushDenials("{{trunk}}") } },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "lint:agents": "bun scripts/agents/lint-agents.ts" } },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      when: "unused-code",
      value: { ignore: ["scripts/agents/delete-guard.ts"] },
    },
  ],
});
