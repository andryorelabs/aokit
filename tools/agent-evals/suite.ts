import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { Exec } from "../real-build/run.ts";
import { type SeededTask, agentOutputFile } from "./tasks.ts";
import { type Variant, applyVariant } from "./variants.ts";

/** File that marks a work directory as made by this tool. */
const marker = ".aokit-agent-evals";

/** Set on each git command so that the user's configuration cannot ask to sign or name anything. */
const gitSettings = [
  "user.name=agent-evals",
  "user.email=agent-evals@example.invalid",
  "commit.gpgSign=false",
  "tag.gpgSign=false",
  "tag.forceSignAnnotated=false",
];

/** The part of the options that decides how many runs there are and what they may cost. */
export interface SuitePlan {
  readonly tasks: readonly SeededTask[];
  readonly variants: readonly Variant[];
  /** Runs of each task under each variant. */
  readonly runs: number;
  readonly runBudgetUsd: number;
  readonly totalBudgetUsd: number;
}

/** Everything {@link runSuite} needs besides the process runner. */
export interface SuiteOptions extends SuitePlan {
  /** The aokit workspace root, holding `packages/aokit/src/cli/main.ts`. */
  readonly workspaceRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Work directory: absent, or made by an earlier suite. A temporary one when not given. */
  readonly directory?: string;
  /** Registry passed to `aokit create --registry`. */
  readonly registry?: string;
  readonly model?: string;
  readonly log: (line: string) => void;
}

/** How one run ended. `failed` is the agent's result; the two errors are the tool's. */
type RunStatus = "passed" | "failed" | "grader-error" | "run-error" | "skipped";

/** One run in the report. */
export interface RunRecord {
  readonly task: string;
  readonly variant: Variant;
  readonly repetition: number;
  readonly status: RunStatus;
  readonly costUsd: number;
  readonly turns: number;
  readonly detail: string;
}

/** The JSON report of a suite. */
export interface SuiteReport {
  readonly reportPath: string;
  readonly runBudgetUsd: number;
  readonly totalBudgetUsd: number;
  readonly spentUsd: number;
  readonly runs: readonly RunRecord[];
}

type Outcome = Pick<RunRecord, "status" | "costUsd" | "turns" | "detail">;

interface AgentResult {
  readonly costUsd: number;
  readonly turns: number;
  /** The agent ended in an error other than its own budget stop, so there is no work to grade. */
  readonly failed: boolean;
}

/** The most a suite can spend. */
export function maximumCostUsd(plan: SuitePlan): number {
  const runs = plan.tasks.length * plan.variants.length * plan.runs;
  return Math.min(plan.totalBudgetUsd, runs * plan.runBudgetUsd);
}

/** Throws when `env` says this is a CI job, where nothing may spend money unattended. */
export function assertNotCi(env: SuiteOptions["env"]): void {
  if ((env.CI ?? "") !== "") {
    throw new Error("agent-evals is a manual command and does not run when CI is set");
  }
}

async function prepareWorkDirectory(directory: string | undefined): Promise<string> {
  if (directory !== undefined && existsSync(directory)) {
    if (existsSync(join(directory, marker))) return directory;
    throw new Error(`refusing to use "${directory}": agent-evals did not create it`);
  }
  let created = directory;
  if (created === undefined) {
    created = await mkdtemp(join(tmpdir(), "aokit-agent-evals-"));
  } else {
    await mkdir(created, { recursive: true });
  }
  await writeFile(join(created, marker), "");
  return created;
}

async function writeSeedFiles(
  root: string,
  files: Readonly<Record<string, string>> = {},
): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }),
  );
}

async function expectSuccess(exec: Exec, command: readonly string[], cwd: string): Promise<void> {
  const result = await exec(command, cwd);
  if (result.exitCode !== 0) {
    const tail = result.output.trim().split("\n").slice(-20).join("\n");
    throw new Error(`${command.slice(0, 3).join(" ")} failed:\n${tail}`);
  }
}

async function createProject(
  options: SuiteOptions,
  exec: Exec,
  task: SeededTask,
  variant: Variant,
  project: string,
): Promise<void> {
  const create = [
    "bun",
    join(options.workspaceRoot, "packages", "aokit", "src", "cli", "main.ts"),
    "create",
    project,
    "--layout",
    "single",
    "--modules",
    task.modules.join(","),
    "--yes",
    "--json",
    "--no-git",
    ...(options.registry === undefined ? [] : ["--registry", options.registry]),
  ];
  await expectSuccess(exec, create, options.workspaceRoot);
  await applyVariant(project, variant);
  await writeSeedFiles(project, task.files);
  const git = ["git", ...gitSettings.flatMap((setting) => ["-c", setting])];
  await expectSuccess(exec, [...git, "init", "--quiet"], project);
  await expectSuccess(exec, [...git, "add", "--all"], project);
  await expectSuccess(
    exec,
    [...git, "commit", "--quiet", "--no-verify", "--message", "eval base"],
    project,
  );
  await expectSuccess(exec, [...git, "tag", "eval-base"], project);
  await writeSeedFiles(project, task.uncommittedFiles);
}

/**
 * The agent run. It loads the Project's instructions, skills and hooks, and leaves out the user's
 * settings and MCP servers so that only the variant differs between runs.
 */
function agentCommand(options: SuiteOptions, prompt: string, budgetUsd: number): string[] {
  return [
    "claude",
    "-p",
    prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "project,local",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--permission-mode",
    "acceptEdits",
    "--allowedTools",
    "Bash(bun run *),Bash(bun test *)",
    "--max-budget-usd",
    String(budgetUsd),
    ...(options.model === undefined ? [] : ["--model", options.model]),
  ];
}

function parseJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** Reads cost and turns from the last `result` message of the agent's `stream-json` output. */
function readAgentResult(output: string): AgentResult | undefined {
  for (const line of output.split("\n").toReversed()) {
    const message = parseJson(line);
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "result" &&
      "total_cost_usd" in message &&
      typeof message.total_cost_usd === "number" &&
      "num_turns" in message &&
      typeof message.num_turns === "number"
    ) {
      const stoppedByBudget = "subtype" in message && message.subtype === "error_max_budget_usd";
      const failed = "is_error" in message && message.is_error === true && !stoppedByBudget;
      return { costUsd: message.total_cost_usd, turns: message.num_turns, failed };
    }
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function grade(
  task: SeededTask,
  project: string,
): Promise<Pick<Outcome, "status" | "detail">> {
  try {
    const result = await task.grade(project);
    return { status: result.pass ? "passed" : "failed", detail: result.detail };
  } catch (error) {
    return { status: "grader-error", detail: messageOf(error) };
  }
}

async function runOnce(
  options: SuiteOptions,
  exec: Exec,
  task: SeededTask,
  variant: Variant,
  directory: string,
  budgetUsd: number,
): Promise<Outcome> {
  const project = join(directory, "project");
  try {
    await mkdir(directory);
    await createProject(options, exec, task, variant, project);
  } catch (error) {
    return { status: "run-error", costUsd: 0, turns: 0, detail: messageOf(error) };
  }
  let output: string;
  try {
    output = (await exec(agentCommand(options, task.prompt, budgetUsd), project)).output;
  } catch (error) {
    return { status: "run-error", costUsd: 0, turns: 0, detail: messageOf(error) };
  }
  await writeFile(join(directory, agentOutputFile), output);
  const result = readAgentResult(output);
  if (result === undefined) {
    const detail = "the agent printed no result; the whole run budget is counted as spent";
    return { status: "run-error", costUsd: budgetUsd, turns: 0, detail };
  }
  const { failed, ...spent } = result;
  if (failed) {
    return { status: "run-error", ...spent, detail: "the agent ended in an error" };
  }
  return { ...spent, ...(await grade(task, project)) };
}

async function writeReport(report: SuiteReport): Promise<void> {
  const temporary = `${report.reportPath}.tmp`;
  await writeFile(temporary, `${JSON.stringify(report, undefined, 2)}\n`);
  await rename(temporary, report.reportPath);
}

/** Every run, one repetition at a time, so a spent budget still leaves the variants comparable. */
function scheduleOf(plan: SuitePlan) {
  return Array.from({ length: plan.runs }, (_, index) => index + 1).flatMap((repetition) =>
    plan.tasks.flatMap((task) => plan.variants.map((variant) => ({ repetition, task, variant }))),
  );
}

/**
 * Runs every task under every variant, one Project per run, until the total budget is spent. The
 * report is rewritten after each run, so an interrupted suite keeps what it paid for.
 */
export async function runSuite(options: SuiteOptions, exec: Exec): Promise<SuiteReport> {
  assertNotCi(options.env);
  const workDirectory = await prepareWorkDirectory(options.directory);
  const suiteDirectory = await mkdtemp(join(workDirectory, "suite-"));
  const runs: RunRecord[] = [];
  let spentUsd = 0;
  const reportNow = (): SuiteReport => ({
    reportPath: join(suiteDirectory, "report.json"),
    runBudgetUsd: options.runBudgetUsd,
    totalBudgetUsd: options.totalBudgetUsd,
    spentUsd,
    runs: [...runs],
  });
  for (const [index, { repetition, task, variant }] of scheduleOf(options).entries()) {
    const remaining = options.totalBudgetUsd - spentUsd;
    const label = `${task.id} ${variant} #${repetition}`;
    let outcome: Outcome = {
      status: "skipped",
      costUsd: 0,
      turns: 0,
      detail: "the total budget is spent",
    };
    if (remaining > 0) {
      options.log(`run ${label}`);
      const directory = join(suiteDirectory, `${index + 1}-${task.id}-${variant}`);
      const budgetUsd = Math.min(options.runBudgetUsd, remaining);
      // oxlint-disable-next-line eslint/no-await-in-loop -- each run depends on what the last one spent
      outcome = await runOnce(options, exec, task, variant, directory, budgetUsd);
    }
    spentUsd += outcome.costUsd;
    runs.push({ task: task.id, variant, repetition, ...outcome });
    options.log(`${outcome.status} ${label}`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- the report follows the runs
    await writeReport(reportNow());
  }
  return reportNow();
}
