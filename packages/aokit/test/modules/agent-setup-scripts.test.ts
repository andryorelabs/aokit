import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  decideRemoval,
  respondToHook,
} from "../../../../registry-src/agent-setup/files/scripts/delete-guard.ts";
import {
  claudeFileProblems,
  hookScripts,
  lintAgents,
  reportProblems,
  settingsProblems,
} from "../../../../registry-src/agent-setup/files/scripts/lint-agents.ts";

const sources = join(import.meta.dir, "../../../../registry-src/agent-setup/files/scripts");
const roots = { repoRoot: "/work/app", tempDirectory: "/scratch" };

let directory = "";

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), "aokit-agent-setup-")));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("decideRemoval", () => {
  test.each(["rm -rf dist", "rm ./a.txt src/b.ts", "rm -f /work/app/dist/x", "rm -r /scratch/x"])(
    "allows %s",
    (command) => {
      expect(decideRemoval(command, roots)).toBe("allow");
    },
  );

  test.each([
    "rm -rf *",
    "rm src/[ab].ts",
    "rm -rf $DIR",
    "rm -rf ${DIR}/x",
    "rm ../other",
    "rm src/../../other",
    "rm a && rm b",
    "rm a; ls",
    "rm a | cat",
    "rm /etc/hosts",
    "rm ~/notes",
    "rm -rf .",
    "rm -rf /scratch",
    "rm -rf .git",
    "rm -rf .GIT",
    "sudo rm a",
  ])("asks for %s", (command) => {
    expect(decideRemoval(command, roots)).toBe("ask");
  });

  test("asks for a relative target when the command runs inside .git", () => {
    const workingDirectory = "/work/app/.git";
    expect(decideRemoval("rm -rf refs", { ...roots, workingDirectory })).toBe("ask");
  });

  test("asks before removing a Project that lives in the temp directory, or its parent", () => {
    const nested = { repoRoot: "/scratch/team/app", tempDirectory: "/scratch" };
    expect(decideRemoval("rm -rf /scratch/team/app", nested)).toBe("ask");
    expect(decideRemoval("rm -rf /scratch/team", nested)).toBe("ask");
    expect(decideRemoval("rm -rf /scratch/team/other", nested)).toBe("allow");
  });

  test("asks when a linked directory leads outside, and allows removing the link itself", async () => {
    const repoRoot = join(directory, "app");
    await mkdir(join(directory, "outside"));
    await mkdir(repoRoot);
    await symlink(join(directory, "outside"), join(repoRoot, "link"), "dir");
    const linked = { repoRoot, tempDirectory: join(directory, "temp") };
    expect(decideRemoval("rm -rf link/data", linked)).toBe("ask");
    expect(decideRemoval("rm -rf link/", linked)).toBe("ask");
    expect(decideRemoval("rm link", linked)).toBe("allow");
  });

  test("allows a target of a Project that is itself reached through a link", async () => {
    await mkdir(join(directory, "real"));
    await symlink(join(directory, "real"), join(directory, "app"), "dir");
    const linked = { repoRoot: join(directory, "app"), tempDirectory: join(directory, "temp") };
    expect(decideRemoval("rm -rf dist", linked)).toBe("allow");
  });
});

function payload(command: string): string {
  return JSON.stringify({ cwd: roots.repoRoot, tool_input: { command } });
}

describe("respondToHook", () => {
  test("approves a literal path", () => {
    expect(respondToHook(payload("rm dist/a.js"), roots)).toContain('"permissionDecision":"allow"');
  });

  test.each(["rm -rf *", "cd src && rm a.ts", "FOO=1 rm a", "(rm a)"])(
    "asks with a reason for %s",
    (command) => {
      const output = respondToHook(payload(command), roots);
      expect(output).toContain('"permissionDecision":"ask"');
      expect(output).toContain("permissionDecisionReason");
    },
  );

  test("resolves relative targets against the directory of the command", () => {
    const outside = JSON.stringify({ cwd: "/elsewhere", tool_input: { command: "rm a" } });
    expect(respondToHook(outside, roots)).toContain('"permissionDecision":"ask"');
  });

  test.each([payload("ls -la"), payload("npm run confirm x"), "not json", "{}"])(
    "says nothing when no removal is named: %s",
    (input) => {
      expect(respondToHook(input, roots)).toBe("");
    },
  );
});

describe("claudeFileProblems", () => {
  test.each([
    "@AGENTS.md",
    "@AGENTS.md\n",
    "<!-- aokit:begin aokit:claude -->\n\n@AGENTS.md\n\n<!-- aokit:end aokit:claude -->\n",
  ])("accepts %j", (text) => {
    expect(claudeFileProblems(text)).toEqual([]);
  });

  test.each([undefined, "", "@AGENTS.md\nMore rules.\n", "@AGENTS.md\n@AGENTS.md\n", "@OTHER.md"])(
    "rejects %j",
    (text) => {
      expect(claudeFileProblems(text)).toHaveLength(1);
    },
  );
});

describe("hookScripts", () => {
  test.each([
    ['bun "$CLAUDE_PROJECT_DIR/scripts/a.ts"', ["scripts/a.ts"]],
    ['"${CLAUDE_PROJECT_DIR}"/hooks/check.sh --fast', ["hooks/check.sh"]],
    ['"$CLAUDE_PROJECT_DIR/my hooks/run"', ["my hooks/run"]],
    ["bun scripts/a.ts && node ./b.mjs", ["scripts/a.ts", "./b.mjs"]],
    ["/opt/tools/a.sh", ["/opt/tools/a.sh"]],
    ["jq -r .tool_input.command", []],
    ["bun run lint", []],
    ["sh ~/mine.sh", []],
    ["eslint src/*.ts", []],
  ])("reads %s", (command, scripts) => {
    expect(hookScripts(command)).toEqual(scripts);
  });
});

const onlyScriptA = (path: string): boolean => path === "scripts/a.ts";

const settingsWith = (...hooks: unknown[]): string =>
  JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks }] } });

describe("settingsProblems", () => {
  test("accepts registered scripts that exist, and settings without hooks", () => {
    const registered = settingsWith({ type: "command", command: "bun scripts/a.ts" });
    expect(settingsProblems(registered, onlyScriptA)).toEqual([]);
    expect(settingsProblems("{}", onlyScriptA)).toEqual([]);
    expect(settingsProblems(undefined, onlyScriptA)).toEqual([]);
  });

  test("names the event and the missing script, in either command form", () => {
    const text = settingsWith(
      { type: "command", command: "bun scripts/b.ts" },
      { type: "command", command: "bun", args: ["${CLAUDE_PROJECT_DIR}/scripts/my c.ts"] },
    );
    const problems = settingsProblems(text, onlyScriptA);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("PreToolUse");
    expect(problems[0]).toContain("scripts/b.ts");
    expect(problems[1]).toContain("scripts/my c.ts");
  });

  test("reports settings that are not valid JSON", () => {
    expect(settingsProblems("{", onlyScriptA)).toHaveLength(1);
  });

  test.each(['{"hooks":[]}', '{"hooks":{"Stop":1}}', '{"hooks":{"Stop":[{"hooks":[null]}]}}', "3"])(
    "ignores shapes it does not know: %s",
    (text) => {
      expect(settingsProblems(text, onlyScriptA)).toEqual([]);
    },
  );
});

describe("the entries", () => {
  beforeEach(async () => {
    await mkdir(join(directory, "scripts/agents"), { recursive: true });
    await Promise.all(
      ["delete-guard.ts", "lint-agents.ts"].map(async (name) =>
        writeFile(
          join(directory, "scripts/agents", name),
          await Bun.file(join(sources, name)).text(),
        ),
      ),
    );
  });

  test("the guard reads the payload and takes the Project from its own location", () => {
    const run = (cwd: string): string =>
      Bun.spawnSync(["bun", join(directory, "scripts/agents/delete-guard.ts")], {
        stdin: new Blob([JSON.stringify({ cwd, tool_input: { command: "rm -rf dist" } })]),
        env: { ...process.env, TMPDIR: "/nonexistent-temp" },
      }).stdout.toString();
    expect(run(directory)).toContain('"allow"');
    expect(run("/")).toContain('"ask"');
  });

  test("lint-agents exits 1 with the problems and 0 without them", async () => {
    const run = () =>
      Bun.spawnSync(["bun", "scripts/agents/lint-agents.ts"], { cwd: directory, stderr: "pipe" });
    const failed = run();
    expect(failed.exitCode).toBe(1);
    expect(failed.stderr.toString()).toContain("CLAUDE.md");
    await writeFile(join(directory, "CLAUDE.md"), "@AGENTS.md\n");
    expect(run().exitCode).toBe(0);
  });

  test("lintAgents reads both files of a directory", async () => {
    await mkdir(join(directory, ".claude"));
    await writeFile(join(directory, "CLAUDE.md"), "@AGENTS.md\n");
    await writeFile(
      join(directory, ".claude/settings.json"),
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: "bun scripts/gone.ts" }] }] } }),
    );
    expect(await lintAgents(directory)).toHaveLength(1);
    await writeFile(join(directory, "scripts/gone.ts"), "");
    expect(await lintAgents(directory)).toEqual([]);
  });

  test("reportProblems writes one line per problem and returns the exit code", async () => {
    const lines: string[] = [];
    const output = { write: (message: string) => lines.push(message) };
    expect(await reportProblems(directory, output)).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith("lint:agents: CLAUDE.md");
    await writeFile(join(directory, "CLAUDE.md"), "@AGENTS.md\n");
    expect(await reportProblems(directory, output)).toBe(0);
    expect(lines).toHaveLength(1);
  });
});
