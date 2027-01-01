import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { Exec } from "../real-build/run.ts";
import { type SuiteOptions, maximumCostUsd, runSuite } from "./suite.ts";
import type { SeededTask } from "./tasks.ts";
import type { Variant } from "./variants.ts";

const agentsFile = [
  "<!-- aokit:begin next:agents -->",
  "## next",
  "<!-- aokit:end next:agents -->",
  "",
  "My own notes.",
  "",
].join("\n");

const projectFiles: Readonly<Record<string, string>> = {
  "AGENTS.md": agentsFile,
  "CLAUDE.md": "@AGENTS.md\n",
  ".claude/skills/next/SKILL.md": "skill\n",
  ".agents/skills/next/SKILL.md": "skill\n",
  "package.json": "{}\n",
};

async function writeFiles(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- fixture files, order does not matter
    await mkdir(dirname(join(root, path)), { recursive: true });
    // oxlint-disable-next-line eslint/no-await-in-loop -- fixture files, order does not matter
    await writeFile(join(root, path), content);
  }
}

async function snapshot(root: string, relative = ""): Promise<Record<string, string>> {
  const entries = await readdir(join(root, relative), { withFileTypes: true });
  const files: Record<string, string> = {};
  for (const entry of entries) {
    const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
    Object.assign(
      files,
      entry.isDirectory()
        ? // oxlint-disable-next-line eslint/no-await-in-loop -- tiny fixture tree
          await snapshot(root, path)
        : // oxlint-disable-next-line eslint/no-await-in-loop -- tiny fixture tree
          { [path]: await readFile(join(root, path), "utf8") },
    );
  }
  return files;
}

function resultLine(cost: number, turns: number): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    total_cost_usd: cost,
    num_turns: turns,
  });
}

interface Stub {
  readonly exec: Exec;
  readonly commands: (readonly string[])[];
  readonly projects: Record<string, string>[];
}

function stubExec(agent: () => string = () => resultLine(0.25, 3), createExitCode = 0): Stub {
  const commands: (readonly string[])[] = [];
  const projects: Record<string, string>[] = [];
  const exec: Exec = async (command, cwd) => {
    commands.push(command);
    if (command.includes("create")) {
      const directory = command[command.indexOf("create") + 1] ?? "";
      await writeFiles(directory, projectFiles);
      return { exitCode: createExitCode, output: "create output" };
    }
    if (command[0] === "claude") {
      projects.push(await snapshot(cwd));
      return { exitCode: 0, output: `noise\n{broken\n${agent()}\n` };
    }
    return { exitCode: 0, output: "" };
  };
  return { exec, commands, projects };
}

const passing: SeededTask = {
  id: "passing",
  prompt: "Do it",
  modules: ["next"],
  grade: () => Promise.resolve({ pass: true, detail: "ok" }),
};

async function options(overrides: Partial<SuiteOptions> = {}): Promise<SuiteOptions> {
  return {
    tasks: [passing],
    variants: ["full"],
    runs: 1,
    runBudgetUsd: 1,
    totalBudgetUsd: 10,
    workspaceRoot: "/workspace",
    env: {},
    directory: join(await mkdtemp(join(tmpdir(), "aokit-evals-test-")), "work"),
    log: () => undefined,
    ...overrides,
  };
}

const allVariants: Variant[] = ["full", "no-regions", "no-skills"];

describe("variants", () => {
  test("differ only in the agent files they remove", async () => {
    const stub = stubExec();

    await runSuite(await options({ variants: allVariants }), stub.exec);

    const [full, noRegions, noSkills] = stub.projects;
    expect(full).toEqual({ ...projectFiles });
    expect(noRegions).toEqual({ ...projectFiles, "AGENTS.md": "\nMy own notes.\n" });
    expect(noSkills).toEqual({
      "AGENTS.md": agentsFile,
      "CLAUDE.md": "@AGENTS.md\n",
      "package.json": "{}\n",
    });
  });
});

describe("agent command", () => {
  test("creates the Project with aokit and keeps project instructions and hooks on", async () => {
    const stub = stubExec();

    await runSuite(await options({ model: "sonnet", registry: "/registry" }), stub.exec);

    const create = stub.commands.find((command) => command.includes("create")) ?? [];
    expect(create).toContain(join("/workspace", "packages", "aokit", "src", "cli", "main.ts"));
    expect(create.join(" ")).toContain("--modules next --yes --json --no-git --registry /registry");
    const agent = stub.commands.find((command) => command[0] === "claude") ?? [];
    expect(agent.join(" ")).toContain("-p Do it --output-format stream-json --verbose");
    expect(agent.join(" ")).toContain("--setting-sources project,local");
    expect(agent.join(" ")).toContain("--max-budget-usd 1");
    expect(agent.join(" ")).toContain("--model sonnet");
    expect(agent).not.toContain("--bare");
    expect(agent).not.toContain("--safe-mode");
    expect(agent).not.toContain("--dangerously-skip-permissions");
  });

  test("commits the seeded Project before adding the uncommitted files", async () => {
    const stub = stubExec();
    const seeded: SeededTask = {
      ...passing,
      files: { "src/seed.ts": "seed\n" },
      uncommittedFiles: { ".env": "A=1\n" },
    };

    await runSuite(await options({ tasks: [seeded] }), stub.exec);

    const git = stub.commands.filter((command) => command[0] === "git");
    const subcommands = ["init", "add", "commit", "tag"];
    expect(git.map((command) => command.find((part) => subcommands.includes(part)))).toEqual(
      subcommands,
    );
    expect(git.every((command) => command.includes("tag.gpgSign=false"))).toBe(true);
    expect(stub.projects[0]).toMatchObject({ "src/seed.ts": "seed\n", ".env": "A=1\n" });
  });
});

describe("report", () => {
  test("records pass, fail, cost and turns, and is written to disk", async () => {
    const failing: SeededTask = {
      ...passing,
      id: "failing",
      grade: () => Promise.resolve({ pass: false, detail: "no" }),
    };

    const report = await runSuite(
      await options({ tasks: [passing, failing], runs: 2 }),
      stubExec().exec,
    );

    expect(report.runs.map((run) => [run.task, run.repetition, run.status])).toEqual([
      ["passing", 1, "passed"],
      ["failing", 1, "failed"],
      ["passing", 2, "passed"],
      ["failing", 2, "failed"],
    ]);
    expect(report.runs[0]).toMatchObject({ costUsd: 0.25, turns: 3, variant: "full" });
    expect(report.spentUsd).toBe(1);
    const written: unknown = JSON.parse(await readFile(report.reportPath, "utf8"));
    expect(written).toEqual(report);
  });

  test("reports a grader error apart from a failed task", async () => {
    const broken: SeededTask = {
      ...passing,
      grade: () => Promise.reject(new Error("grader broke")),
    };

    const report = await runSuite(await options({ tasks: [broken] }), stubExec().exec);

    expect(report.runs[0]).toMatchObject({ status: "grader-error", detail: "grader broke" });
  });

  test("reports a failed create as a run error that costs nothing", async () => {
    const report = await runSuite(await options(), stubExec(undefined, 4).exec);

    expect(report.runs[0]).toMatchObject({ status: "run-error", costUsd: 0 });
    expect(report.runs[0]?.detail).toContain("create output");
  });

  test("charges the whole run budget when the agent gives no result", async () => {
    const report = await runSuite(await options(), stubExec(() => "crash").exec);

    expect(report.runs[0]).toMatchObject({ status: "run-error", costUsd: 1, turns: 0 });
  });
});

function errorLine(subtype: string): string {
  return JSON.stringify({
    type: "result",
    subtype,
    is_error: true,
    total_cost_usd: 0.5,
    num_turns: 1,
  });
}

describe("agent error results", () => {
  test("reports an API error result as a run error without grading it", async () => {
    let graded = 0;
    const task: SeededTask = {
      ...passing,
      grade: () => {
        graded += 1;
        return Promise.resolve({ pass: true, detail: "ok" });
      },
    };

    const report = await runSuite(
      await options({ tasks: [task] }),
      stubExec(() => errorLine("success")).exec,
    );

    expect(report.runs[0]).toMatchObject({ status: "run-error", costUsd: 0.5, turns: 1 });
    expect(graded).toBe(0);
  });

  test("grades a run that its budget stopped", async () => {
    const report = await runSuite(
      await options(),
      stubExec(() => errorLine("error_max_budget_usd")).exec,
    );

    expect(report.runs[0]).toMatchObject({ status: "passed", costUsd: 0.5 });
  });
});

describe("budgets", () => {
  test("starts no run after the total is spent and caps each run by what is left", async () => {
    const stub = stubExec(() => resultLine(0.75, 2));

    const report = await runSuite(
      await options({ runs: 4, runBudgetUsd: 1, totalBudgetUsd: 1.5 }),
      stub.exec,
    );

    expect(report.runs.map((run) => run.status)).toEqual([
      "passed",
      "passed",
      "skipped",
      "skipped",
    ]);
    const caps = stub.commands
      .filter((command) => command[0] === "claude")
      .map((command) => command[command.indexOf("--max-budget-usd") + 1]);
    expect(caps).toEqual(["1", "0.75"]);
  });

  test("states the maximum cost as the smaller of the total and the run budgets", () => {
    const plan = { tasks: [passing], variants: allVariants, runs: 2, runBudgetUsd: 0.5 };

    expect(maximumCostUsd({ ...plan, totalBudgetUsd: 10 })).toBe(3);
    expect(maximumCostUsd({ ...plan, totalBudgetUsd: 2 })).toBe(2);
  });
});

describe("refusals", () => {
  test("refuses to run when CI is set", async () => {
    const stub = stubExec();

    const suite = runSuite(await options({ env: { CI: "true" } }), stub.exec);

    expect(String(await suite.catch((error: unknown) => error))).toContain("CI is set");
    expect(stub.commands).toEqual([]);
  });

  test("refuses a directory it did not create", async () => {
    const directory = await mkdtemp(join(tmpdir(), "aokit-evals-foreign-"));
    const stub = stubExec();

    const suite = runSuite(await options({ directory }), stub.exec);

    expect(String(await suite.catch((error: unknown) => error))).toContain("did not create");
    expect(stub.commands).toEqual([]);
  });

  test("reuses a directory it created earlier, and makes one when none is given", async () => {
    const first = await options();
    await runSuite(first, stubExec().exec);

    const again = await runSuite(first, stubExec().exec);
    const { directory: _unused, ...rest } = first;
    const temporary = await runSuite(rest, stubExec().exec);

    expect(again.runs[0]?.status).toBe("passed");
    expect(existsSync(temporary.reportPath)).toBe(true);
    expect(temporary.reportPath.startsWith(tmpdir())).toBe(true);
  });
});
