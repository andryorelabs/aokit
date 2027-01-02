import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runCommand } from "./processes.ts";
import { runProofStep } from "./proof-run.ts";
import { checkHooksCommit, checkRuleFixtures, checkTypeAwareBackend } from "./rule-proof.ts";
import type { Exec, ExecResult, RunContext } from "./run.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-hooks-proof-"));
  temporaryDirectories.push(directory);
  return directory;
}

function contextOf(projectDirectory: string, exec: Exec): RunContext {
  return { exec, projectDirectory, workspaceRoot: "/workspace", log: () => undefined };
}

const passed: ExecResult = { exitCode: 0, output: "" };

/** A Project whose `commit-msg` hook only accepts `chore:` messages, or `accepts` anything. */
async function commitProject(accepts: "conventional" | "anything" | "nothing") {
  const directory = await temporaryDirectory();
  const verdicts = {
    anything: "exit 0",
    nothing: "exit 1",
    conventional: 'grep -q "^chore:" "$1" || { echo "type may not be empty"; exit 1; }',
  };
  const exec: Exec = async (command, cwd, options) => {
    if (command.join(" ") !== "bun run prepare") return runCommand(command, cwd, options);
    const hook = join(directory, ".git", "hooks", "commit-msg");
    await writeFile(hook, `#!/bin/sh\n${verdicts[accepts]}\n`, "utf8");
    await chmod(hook, 0o755);
    return passed;
  };
  await writeFile(join(directory, "file.txt"), "content\n", "utf8");
  return contextOf(directory, exec);
}

describe("checkHooksCommit", () => {
  test("passes when the bad message is refused and the good one accepted", async () => {
    const result = await checkHooksCommit(await commitProject("conventional"));
    expect(result).toEqual(passed);
  });

  test("fails when a bad message gets through", async () => {
    const result = await checkHooksCommit(await commitProject("anything"));
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("accepted a bad commit message");
  });

  test("fails when a good message is refused", async () => {
    const result = await checkHooksCommit(await commitProject("nothing"));
    expect(result.exitCode).toBe(1);
  });
});

const reported = "x.ts: typescript-js(prefer-optional-chain)\nx.ts: unicorn-js(no-for-each)";

async function fixtureRun(result: ExecResult) {
  const directory = await temporaryDirectory();
  await mkdir(join(directory, "apps", "web", "src"), { recursive: true });
  const fixture = join(directory, "apps", "web", "src", "aokit-rule-fixture.ts");
  let present = false;
  const exec: Exec = () => {
    present = existsSync(fixture);
    return Promise.resolve(result);
  };
  const outcome = await checkRuleFixtures(contextOf(directory, exec), "apps/web");
  return { outcome, present, left: existsSync(fixture) };
}

describe("checkRuleFixtures", () => {
  test("passes when lint reports both plugins, and removes the fixture", async () => {
    const { outcome, present, left } = await fixtureRun({ exitCode: 1, output: reported });
    expect(outcome).toEqual(passed);
    expect(present).toBe(true);
    expect(left).toBe(false);
  });

  test("fails when a plugin reports nothing", async () => {
    const { outcome } = await fixtureRun({ exitCode: 1, output: "unicorn-js(no-for-each)" });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.output).toContain("typescript-js(prefer-optional-chain)");
  });
});

const binaries = ["tsrs-lint", "tsgolint"];

/** A Project whose lint runs the first installed backend, which `remove tsrs` takes away. */
async function lintProject(choose: (installed: readonly string[]) => string | undefined) {
  const directory = await temporaryDirectory();
  const bin = join(directory, "node_modules", ".bin");
  await mkdir(bin, { recursive: true });
  const installed = new Set(binaries);
  await Promise.all(
    binaries.map(async (name) => {
      await writeFile(join(bin, name), "#!/bin/sh\nexit 0\n", "utf8");
      await chmod(join(bin, name), 0o755);
    }),
  );
  const commands: string[] = [];
  const exec: Exec = async (command) => {
    commands.push(command.join(" "));
    if (command.includes("remove")) {
      installed.delete("tsrs-lint");
      await rm(join(bin, "tsrs-lint"));
      return passed;
    }
    const backend = choose([...installed]);
    return backend === undefined ? passed : runCommand([join(bin, backend)], directory);
  };
  return { context: contextOf(directory, exec), bin, commands };
}

/**
 * The proof puts `sh` scripts in front of the extensionless links in `node_modules/.bin`. Windows
 * has executables there instead, and the real build only runs on Linux.
 */
const posixTest = test.skipIf(process.platform === "win32");

describe("checkTypeAwareBackend", () => {
  posixTest("proves tsrs-lint with the Module and tsgolint after removing it", async () => {
    const { context, bin, commands } = await lintProject((installed) => installed[0]);
    expect(await checkTypeAwareBackend(context)).toEqual(passed);
    expect(commands).toEqual([
      "bun run lint",
      "bun /workspace/packages/aokit/src/cli/main.ts remove tsrs --yes --json",
      "bun run lint",
    ]);
    expect(await readFile(join(bin, "tsgolint"), "utf8")).toBe("#!/bin/sh\nexit 0\n");
  });

  posixTest("fails when Oxlint runs another backend than the expected one", async () => {
    const { context } = await lintProject(() => "tsgolint");
    const result = await checkTypeAwareBackend(context);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("expected tsrs-lint");
  });

  test("fails when Oxlint runs no backend", async () => {
    const { context } = await lintProject(() => undefined);
    expect((await checkTypeAwareBackend(context)).exitCode).toBe(1);
  });
});

test.each(["rule-fixtures", "hooks-commit", "type-aware-backend"] as const)(
  "runs the %s step and reports its failure",
  async (kind) => {
    const directory = await temporaryDirectory();
    await mkdir(join(directory, "src"), { recursive: true });
    await mkdir(join(directory, "node_modules"), { recursive: true });
    const context = contextOf(directory, () => Promise.resolve({ exitCode: 1, output: "broken" }));
    const result = await runProofStep(context, { name: kind, cwd: "", kind, args: [] });
    expect(result?.exitCode).toBe(1);
  },
);
