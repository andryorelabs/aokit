import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  interruptProcesses,
  resetInterruption,
  runCommand,
  startProcess,
  stopAllProcesses,
  wasInterrupted,
} from "./processes.ts";
import { type Exec, type RunContext, runCombination } from "./run.ts";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function write(root: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content, "utf8");
    }),
  );
}

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-proof-"));
  temporaryDirectories.push(directory);
  return directory;
}

function doctorReport(byState: Record<string, string[]> = {}, problems: unknown[] = []) {
  const drift = { modified: [], deleted: [], unknown: [], ...byState };
  return JSON.stringify({ ok: true, data: { byState: drift, problems } });
}

const ok = { exitCode: 0, output: doctorReport() };
const combination = { layout: "monorepo", modules: ["next"] } as const;

interface Scenario {
  readonly files: Record<string, string>;
  readonly respond?: (command: string) => { exitCode: number; output: string } | undefined;
  readonly devServer?: (root: string) => Promise<void>;
  readonly devOutput?: string;
  readonly devExit?: number;
}

async function run(scenario: Scenario) {
  const projectDirectory = await temporaryDirectory();
  await write(projectDirectory, scenario.files);
  const commands: string[] = [];
  let stopped = 0;
  const exec: Exec = (command) => {
    const line = command.join(" ");
    commands.push(line);
    return Promise.resolve(scenario.respond?.(line) ?? ok);
  };
  const start: RunContext["start"] = () => {
    const written = scenario.devServer?.(projectDirectory) ?? Promise.resolve();
    let output = "";
    const announce = async (): Promise<void> => {
      await written;
      output = scenario.devOutput ?? "✓ Ready in 1s";
    };
    void announce();
    return {
      exited:
        scenario.devExit === undefined
          ? new Promise<number>(() => undefined)
          : Promise.resolve(scenario.devExit),
      output: () => output,
      stop: () => {
        stopped += 1;
        return Promise.resolve();
      },
    };
  };
  const result = await runCombination(combination, {
    exec,
    start,
    workspaceRoot: "/workspace",
    projectDirectory,
    readyTimeoutMs: 300,
    settleMs: 0,
    log: () => undefined,
  });
  return { result, commands, stopped, projectDirectory };
}

const pointer = "Before writing Next code, read `apps/web/node_modules/next/dist/docs/`.\n";

describe("docs-pointers", () => {
  test("passes when a pointer resolves from its Target or from the root", async () => {
    const { result } = await run({
      files: {
        "AGENTS.md": `${pointer}Read \`apps/jobs/node_modules/trigger.dev/skills/\`.\n`,
        "apps/web/node_modules/next/dist/docs/index.md": "",
        "node_modules/trigger.dev/skills/index.md": "",
      },
    });
    expect(result.ok).toBe(true);
  });

  test("fails and names the pointers that do not exist", async () => {
    const { result } = await run({ files: { "AGENTS.md": pointer } });
    expect(result.failedStep).toBe("docs-pointers");
    expect(result.output).toContain("apps/web/node_modules/next/dist/docs/");
  });
});

const nextProject = {
  "AGENTS.md": "# Project\n",
  "package.json": JSON.stringify({ scripts: { dev: "next dev" } }),
  "apps/web/package.json": JSON.stringify({ dependencies: { next: "1" } }),
};

describe("dev-agent-files", () => {
  test("passes, checks drift and stops the server when agent files stay as they were", async () => {
    const { result, commands, stopped } = await run({ files: nextProject });
    expect(result.ok).toBe(true);
    expect(stopped).toBe(1);
    expect(commands.at(-1)).toContain("doctor");
  });

  test("accepts the bun.lock of an uncommitted Project as the only unknown file", async () => {
    const report = { exitCode: 10, output: doctorReport({ unknown: ["bun.lock"] }) };
    const { result } = await run({
      files: nextProject,
      respond: (line) => (line.includes("doctor") ? report : undefined),
    });
    expect(result.ok).toBe(true);
  });

  test.each([
    ["a changed file", doctorReport({ modified: ["apps/web/tsconfig.json"] }), "tsconfig.json"],
    ["a problem", doctorReport({}, [{ message: "lockfile integrity" }]), "lockfile integrity"],
    ["no report", "crashed", "crashed"],
    ["an incomplete report", JSON.stringify({ data: { byState: {}, problems: [] } }), "no report"],
    ["a removed file", doctorReport({ deleted: ["CLAUDE.md"] }), "deleted CLAUDE.md"],
    ["an extra file", doctorReport({ unknown: ["apps/web/x.md"] }), "unknown apps/web/x.md"],
  ])("fails when aokit doctor reports %s", async (_what, output, expected) => {
    const { result } = await run({
      files: nextProject,
      respond: (line) => (line.includes("doctor") ? { exitCode: 10, output } : undefined),
    });
    expect(result.failedStep).toBe("dev-agent-files");
    expect(result.output).toContain(expected);
  });

  test("fails with the diff when the server edits or adds an AGENTS.md", async () => {
    const { result, stopped } = await run({
      files: nextProject,
      devServer: (root) =>
        write(root, {
          "AGENTS.md": "# Project\n<!-- next block -->\n",
          "apps/web/AGENTS.md": "new\n",
        }),
    });
    expect(result.failedStep).toBe("dev-agent-files");
    expect(result.output).toContain("+<!-- next block -->");
    expect(result.output).toContain("apps/web/AGENTS.md");
    expect(stopped).toBe(1);
  });

  test("shows the lines the server removed", async () => {
    const { result } = await run({
      files: nextProject,
      devServer: (root) => write(root, { "AGENTS.md": "# Renamed\n" }),
    });
    expect(result.output).toContain("-# Project\n+# Renamed");
  });

  test("reports a server that exits before it is ready", async () => {
    const { result } = await run({ files: nextProject, devOutput: "boom", devExit: 1 });
    expect(result.output).toContain("exited with code 1");
  });

  test("stops the server when it never becomes ready", async () => {
    const { result, stopped } = await run({ files: nextProject, devOutput: "compiling" });
    expect(result.failedStep).toBe("dev-agent-files");
    expect(result.output).toContain("not ready");
    expect(stopped).toBe(1);
  });
});

describe("test-browser", () => {
  test("installs Chromium before it runs the browser tests", async () => {
    const { result, commands } = await run({
      files: { "package.json": JSON.stringify({ scripts: { "test:browser": "vitest" } }) },
    });
    expect(result.ok).toBe(true);
    expect(commands.slice(-2)).toEqual([
      "bunx playwright install chromium",
      "bun run test:browser",
    ]);
  });
});

describe("test-integration", () => {
  const files = { "package.json": JSON.stringify({ scripts: { "test:integration": "bun test" } }) };

  test("runs on a fresh database server and removes it", async () => {
    const { result, commands } = await run({
      files,
      respond: (line) => (line.includes("psql") ? { exitCode: 0, output: "\n" } : undefined),
    });
    expect(result.ok).toBe(true);
    expect(
      commands.filter((line) => /db:up|test:integration|psql|down -v/.test(line)),
    ).toHaveLength(4);
    expect(commands.at(-1)).toBe("docker compose down -v");
  });

  test("fails when a test database is left behind, and still removes the server", async () => {
    const { result, commands } = await run({
      files,
      respond: (line) =>
        line.includes("psql") ? { exitCode: 0, output: "aokit_test_run_a_1\n" } : undefined,
    });
    expect(result.failedStep).toBe("test-integration");
    expect(result.output).toContain("aokit_test_run_a_1");
    expect(commands.at(-1)).toBe("docker compose down -v");
  });

  test("reports the failing tests and removes the server", async () => {
    const { result, commands } = await run({
      files,
      respond: (line) =>
        line.includes("test:integration") ? { exitCode: 1, output: "1 fail" } : undefined,
    });
    expect(result).toMatchObject({ ok: false, failedStep: "test-integration", output: "1 fail" });
    expect(commands.at(-1)).toBe("docker compose down -v");
  });
});

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function waitUntilDead(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 50 && isAlive(pid); attempt += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- polling
    await Bun.sleep(20);
  }
  return !isAlive(pid);
}

describe.skipIf(process.platform === "win32")("interrupting the real build", () => {
  afterEach(resetInterruption);

  test("refuses further commands but still runs the cleanup", async () => {
    await interruptProcesses();

    const refused = await runCommand(["sh", "-c", "echo ran"], tmpdir());
    const cleanup = await runCommand(["sh", "-c", "echo cleaned"], tmpdir(), { cleanup: true });

    expect(wasInterrupted()).toBe(true);
    expect(refused).toEqual({ exitCode: 130, output: "interrupted" });
    expect(cleanup).toEqual({ exitCode: 0, output: "cleaned\n" });
  });
});

describe.skipIf(process.platform === "win32")("processes", () => {
  const spawnChild = "sleep 30 & echo $!; ";

  test.each([
    ["success", `${spawnChild}exit 0`, 0],
    ["failure", `${spawnChild}exit 3`, 3],
    ["timeout", `${spawnChild}wait`, 124],
  ])("leaves no process behind on %s", async (_name, script, exitCode) => {
    const result = await runCommand(["sh", "-c", script], tmpdir(), { timeoutMs: 500 });
    expect(result.exitCode).toBe(exitCode);
    expect(await waitUntilDead(Number(result.output.split("\n")[0]))).toBe(true);
  });

  test("keeps what a command writes to stderr", async () => {
    const result = await runCommand(["sh", "-c", "echo out; echo err >&2"], tmpdir());
    expect(result).toEqual({ exitCode: 0, output: "out\nerr\n" });
  });

  test("reports a command that cannot start", async () => {
    const result = await runCommand(["aokit-no-such-command"], tmpdir());
    expect(result.exitCode).toBe(127);
    expect(result.output).toContain("aokit-no-such-command");
  });

  test("stops every process still running when the run is interrupted", async () => {
    const server = startProcess(["sleep", "30"], tmpdir());
    await stopAllProcesses();
    expect(await server.exited).not.toBe(0);
  });

  test("stop treats the EPERM of a group of exited processes as gone", async () => {
    const server = startProcess(["true"], tmpdir());
    const kill = spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("operation not permitted"), { code: "EPERM" });
    });
    try {
      await server.stop();
    } finally {
      kill.mockRestore();
    }
    expect(await server.exited).toBe(0);
  });

  test("stop ends a started process and its children, even one that ignores SIGTERM", async () => {
    const server = startProcess(["sh", "-c", `trap '' TERM; ${spawnChild}wait`], tmpdir(), {
      graceMs: 100,
    });
    while (!server.output().includes("\n")) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- polling
      await Bun.sleep(10);
    }
    await server.stop();
    expect(await waitUntilDead(Number(server.output().split("\n")[0]))).toBe(true);
  });
});
