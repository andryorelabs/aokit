import { join } from "node:path";

import type { Step } from "./plan.ts";
import { startProcess } from "./processes.ts";
import {
  diffAgentFiles,
  freePort,
  missingDocsPointers,
  readAgentFiles,
  waitUntilReady,
} from "./proof.ts";
import { checkHooksCommit, checkRuleFixtures, checkTypeAwareBackend } from "./rule-proof.ts";
import type { ExecResult, RunContext } from "./run.ts";

const passed: ExecResult = { exitCode: 0, output: "" };
const defaultReadyTimeoutMs = 3 * 60_000;
const defaultSettleMs = 3000;

const adminUrl = "postgresql://postgres:postgres@localhost:5432/postgres";
const leftoverQuery =
  "select datname from pg_database where starts_with(datname, 'aokit_test_run_')";

function failed(output: string): ExecResult {
  return { exitCode: 1, output };
}

async function checkDocsPointers(context: RunContext): Promise<ExecResult> {
  const missing = await missingDocsPointers(context.projectDirectory);
  if (missing.length === 0) return passed;
  return failed(`AGENTS.md names docs that are not installed:\n${missing.join("\n")}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pathsOf(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string")
    ? value
    : undefined;
}

/** The drift an `aokit doctor --json` envelope reports, or `undefined` when it holds no report. */
function driftOf(envelope: unknown): string[] | undefined {
  const data = isRecord(envelope) ? envelope.data : undefined;
  if (!isRecord(data) || !isRecord(data.byState) || !Array.isArray(data.problems)) return undefined;
  const modified = pathsOf(data.byState.modified);
  const deleted = pathsOf(data.byState.deleted);
  const unknown = pathsOf(data.byState.unknown);
  if (modified === undefined || deleted === undefined || unknown === undefined) return undefined;
  return [
    ...modified.map((path) => `modified ${path}`),
    ...deleted.map((path) => `deleted ${path}`),
    ...unknown.filter((path) => path !== "bun.lock").map((path) => `unknown ${path}`),
    ...data.problems.map((problem) =>
      isRecord(problem) ? String(problem.message) : String(problem),
    ),
  ];
}

/**
 * Runs `aokit doctor` and fails on any drift or problem, except the `bun.lock` that stays untracked
 * only because the real build never commits the Project.
 */
async function checkDrift(context: RunContext): Promise<ExecResult> {
  const cli = join(context.workspaceRoot, "packages", "aokit", "src", "cli", "main.ts");
  const result = await context.exec(["bun", cli, "doctor", "--json"], context.projectDirectory);
  const drift = driftOf(parseJson(result.output));
  if (drift === undefined) return failed(`aokit doctor gave no report:\n${result.output}`);
  return drift.length === 0 ? passed : failed(`aokit doctor reports drift:\n${drift.join("\n")}`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

async function runDevServer(context: RunContext, step: Step): Promise<ExecResult> {
  const server = (context.start ?? startProcess)(["bun", ...step.args], context.projectDirectory, {
    env: { PORT: String(await freePort()), NEXT_TELEMETRY_DISABLED: "1", CLAUDECODE: "1" },
  });
  try {
    await waitUntilReady(server, context.readyTimeoutMs ?? defaultReadyTimeoutMs);
    await Bun.sleep(context.settleMs ?? defaultSettleMs);
    return passed;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return failed(`${error.message}\n${server.output()}`);
  } finally {
    await server.stop();
  }
}

/**
 * Starts the dev server once as a coding agent would, stops it, and fails if an agent file changed
 * or appeared, or if `aokit doctor` then reports drift.
 */
async function checkDevAgentFiles(context: RunContext, step: Step): Promise<ExecResult> {
  const before = await readAgentFiles(context.projectDirectory);
  const started = await runDevServer(context, step);
  const diff = diffAgentFiles(before, await readAgentFiles(context.projectDirectory));
  if (diff !== "") return failed(`the dev server changed the agent files:\n${diff}`);
  if (started.exitCode !== 0) return started;
  return checkDrift(context);
}

async function runBrowserTests(context: RunContext, step: Step): Promise<ExecResult> {
  const install = ["bunx", "playwright", "install"];
  if (context.installSystemDependencies === true) install.push("--with-deps");
  const installed = await context.exec(
    [...install, "chromium"],
    join(context.projectDirectory, step.cwd),
  );
  if (installed.exitCode !== 0) return installed;
  return context.exec(["bun", ...step.args], context.projectDirectory);
}

/**
 * Runs the integration tests on the Project's own Postgres under a Compose name of this run, fails
 * if a worker database outlives them, and removes the server with its volume.
 */
async function runIntegrationTests(context: RunContext, step: Step): Promise<ExecResult> {
  const env = {
    COMPOSE_PROJECT_NAME: `aokit-real-build-${crypto.randomUUID().slice(0, 8)}`,
    INTEGRATION_ADMIN_URL: adminUrl,
  };
  const exec = (command: readonly string[]): Promise<ExecResult> =>
    context.exec(command, context.projectDirectory, { env });
  let result: ExecResult;
  try {
    result = await exec(["bun", "run", "db:up"]);
    if (result.exitCode === 0) result = await exec(["bun", ...step.args]);
    if (result.exitCode === 0) {
      const psql = ["docker", "compose", "exec", "-T", "postgres", "psql", "-U", "postgres"];
      result = await exec([...psql, "-At", "-c", leftoverQuery]);
      const leftover = result.output.trim();
      if (result.exitCode === 0 && leftover !== "") {
        result = failed(`test databases were left behind:\n${leftover}`);
      }
    }
  } finally {
    const removed = await context.exec(
      ["docker", "compose", "down", "-v"],
      context.projectDirectory,
      { env, cleanup: true },
    );
    if (removed.exitCode !== 0) context.log(`could not remove the database:\n${removed.output}`);
  }
  return result;
}

/** Runs one proof step and reports it like a command. */
export function runProofStep(context: RunContext, step: Step): Promise<ExecResult> | undefined {
  switch (step.kind) {
    case "docs-pointers":
      return checkDocsPointers(context);
    case "dev-agent-files":
      return checkDevAgentFiles(context, step);
    case "test-browser":
      return runBrowserTests(context, step);
    case "test-integration":
      return runIntegrationTests(context, step);
    case "rule-fixtures":
      return checkRuleFixtures(context, step.cwd);
    case "hooks-commit":
      return checkHooksCommit(context);
    case "type-aware-backend":
      return checkTypeAwareBackend(context);
    case "install":
    case "generate":
    case "build":
    case "typecheck":
    case "script":
      return undefined;
  }
  return undefined;
}
