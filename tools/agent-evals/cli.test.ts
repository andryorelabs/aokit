import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Exec } from "../real-build/run.ts";
import { type CliContext, runCli } from "./cli.ts";

function context(exec: Exec, env: CliContext["env"] = {}) {
  const written: string[] = [];
  const value: CliContext = {
    exec,
    env,
    workspaceRoot: "/workspace",
    write: (text) => written.push(text),
  };
  return { value, output: () => written.join("") };
}

const refusesToSpawn: Exec = () => Promise.reject(new Error("must not spawn"));

const agent: Exec = async (command) => {
  if (command.includes("create")) {
    await mkdir(command[command.indexOf("create") + 1] ?? "");
  }
  const result = { type: "result", total_cost_usd: 0.2, num_turns: 4 };
  return { exitCode: 0, output: command[0] === "claude" ? JSON.stringify(result) : "" };
};

async function work(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), "aokit-evals-cli-")), "work");
}

describe("runCli", () => {
  test("without --yes prints the plan and the maximum cost and runs nothing", async () => {
    const { value, output } = context(refusesToSpawn);

    expect(await runCli([], value)).toBe(0);
    expect(output()).toContain("runs: 54 (3 per task and variant)");
    expect(output()).toContain("maximum cost: $10.00");
    expect(output()).toContain("pass --yes");
  });

  test("with --yes runs the selection and prints a comparison", async () => {
    const { value, output } = context(agent);

    const code = await runCli(
      [
        "--yes",
        "--runs",
        "1",
        "--tasks",
        "add-page",
        "--variants",
        "full,no-skills",
        "--model",
        "sonnet",
        "--registry",
        "/registry",
        "--directory",
        await work(),
      ],
      value,
    );

    expect(code).toBe(0);
    expect(output()).toContain("maximum cost: $1.00");
    expect(output()).toContain("full: passed 0/1, mean cost $0.20, mean turns 4.0");
    expect(output()).toContain("add-page: full 0/1, no-skills 0/1");
    expect(output()).toContain("spent $0.40 of $10.00");
    expect(output()).toContain("report.json");
  });

  test("exits 1 when a run could not be done", async () => {
    const { value, output } = context(refusesToSpawn);

    const code = await runCli(
      ["--yes", "--runs", "1", "--tasks", "add-page", "--directory", await work()],
      value,
    );

    expect(code).toBe(1);
    expect(output()).toContain("full: passed 0/0, mean cost $0.00, mean turns 0.0");
    expect(output()).toContain("run errors 1");
  });

  test.each([
    [["--runs", "1.5"], "--runs needs a positive integer"],
    [["--total-budget", "0"], "--total-budget needs a positive amount"],
    [["--run-budget", "x"], "--run-budget needs a positive amount"],
    [["--tasks", "nope"], 'unknown name "nope"'],
    [["--variants", "bare"], 'unknown name "bare"'],
  ])("rejects %j", async (argv, message) => {
    expect(
      String(await runCli(argv, context(refusesToSpawn).value).catch((error: unknown) => error)),
    ).toContain(message);
  });

  test("refuses under CI before printing anything", async () => {
    const { value, output } = context(refusesToSpawn, { CI: "1" });

    expect(String(await runCli(["--yes"], value).catch((error: unknown) => error))).toContain(
      "CI is set",
    );
    expect(output()).toBe("");
  });
});

describe("main", () => {
  const entry = join(import.meta.dir, "main.ts");
  const spawn = (ci: string) => Bun.spawnSync(["bun", entry], { env: { ...process.env, CI: ci } });

  test("prints the plan, and exits 2 under CI", () => {
    const planned = spawn("");
    const refused = spawn("true");

    expect(planned.exitCode).toBe(0);
    expect(planned.stdout.toString()).toContain("maximum cost");
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr.toString()).toContain("CI is set");
  });
});
