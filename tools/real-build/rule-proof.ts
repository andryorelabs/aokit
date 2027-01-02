import { chmod, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ExecResult, RunContext } from "./run.ts";

const passed: ExecResult = { exitCode: 0, output: "" };

const identity = [
  "-c",
  "user.name=aokit",
  "-c",
  "user.email=aokit@localhost",
  "-c",
  "commit.gpgsign=false",
];

const badMessage = "update things";
const goodMessage = "chore: install dependencies";

/** What commitlint prints for a message without a type, so another failing hook does not count. */
const refusal = /may not be empty/u;

const backends = ["tsrs-lint", "tsgolint"] as const;

type Backend = (typeof backends)[number];

function failed(output: string): ExecResult {
  return { exitCode: 1, output };
}

/** One violation of a rule of each ESLint plugin that `oxlint-strict` loads. */
const ruleFixture = `/** Reads a name. */
export function readName(user: { name: string } | undefined): string | undefined {
  return user && user.name;
}

/** Prints every name. */
export function printNames(names: readonly string[]): void {
  names.forEach((name) => {
    console.log(name);
  });
}
`;

const fixtureRules = ["typescript-js(prefer-optional-chain)", "unicorn-js(no-for-each)"];

/** Adds a file that breaks one rule per plugin and expects lint to report both. */
export async function checkRuleFixtures(
  context: RunContext,
  appDirectory: string,
): Promise<ExecResult> {
  const fixture = join(context.projectDirectory, appDirectory, "src", "aokit-rule-fixture.ts");
  await writeFile(fixture, ruleFixture, "utf8");
  try {
    const linted = await context.exec(["bun", "run", "lint"], context.projectDirectory);
    const missing = fixtureRules.filter((rule) => !linted.output.includes(rule));
    if (missing.length === 0) return passed;
    return failed(`lint did not report ${missing.join(", ")}:\n${linted.output}`);
  } finally {
    await rm(fixture, { force: true });
  }
}

/** Installs the hooks, then expects them to refuse a bad commit message and accept a good one. */
export async function checkHooksCommit(context: RunContext): Promise<ExecResult> {
  const exec = (command: readonly string[]): Promise<ExecResult> =>
    context.exec(command, context.projectDirectory);
  const commit = (message: string): Promise<ExecResult> =>
    exec(["git", ...identity, "commit", "--allow-empty", "-m", message]);

  for (const command of [
    ["git", "init", "--quiet"],
    ["bun", "run", "prepare"],
    ["git", "add", "--all"],
  ]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each command depends on the previous one
    const result = await exec(command);
    if (result.exitCode !== 0) return result;
  }

  const refused = await commit(badMessage);
  if (refused.exitCode === 0) return failed(`the hooks accepted a bad commit message`);
  if (!refusal.test(refused.output)) {
    return failed(`the bad commit message was not refused by commitlint:\n${refused.output}`);
  }
  const accepted = await commit(goodMessage);
  return accepted.exitCode === 0 ? passed : accepted;
}

async function existingPath(path: string): Promise<string | undefined> {
  try {
    return await realpath(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Puts a shim that records its name in front of one installed backend; returns the undo. */
async function traceBackend(
  binDirectory: string,
  name: Backend,
  trace: string,
): Promise<(() => Promise<void>) | undefined> {
  const path = join(binDirectory, name);
  const installed = await existingPath(path);
  if (installed === undefined) return undefined;
  const original = `${path}.aokit-traced`;
  await rename(path, original);
  const target = await realpath(original);
  await writeFile(path, `#!/bin/sh\necho ${name} >> "${trace}"\nexec "${target}" "$@"\n`, "utf8");
  await chmod(path, 0o755);
  return () => rename(original, path);
}

/** Lints the Project and expects Oxlint to run `expected` and no other type-aware backend. */
async function lintWith(context: RunContext, expected: Backend): Promise<ExecResult> {
  const binDirectory = join(context.projectDirectory, "node_modules", ".bin");
  const trace = join(context.projectDirectory, "node_modules", ".aokit-backend-trace");
  await writeFile(trace, "", "utf8");
  const restores = await Promise.all(
    backends.map((name) => traceBackend(binDirectory, name, trace)),
  );
  try {
    const linted = await context.exec(["bun", "run", "lint"], context.projectDirectory);
    if (linted.exitCode !== 0) return linted;
    const used = [...new Set((await readFile(trace, "utf8")).split("\n").filter(Boolean))];
    if (used.length === 1 && used[0] === expected) return passed;
    const ran = used.length === 0 ? "no type-aware backend" : used.join(", ");
    return failed(`expected ${expected}, but Oxlint ran ${ran}`);
  } finally {
    await Promise.all(restores.map((restore) => restore?.() ?? Promise.resolve()));
    await rm(trace, { force: true });
  }
}

/**
 * Proves that Oxlint runs `tsrs-lint` with the `tsrs` Module, then removes the Module and proves it
 * runs `tsgolint`. It changes the Project, so it is the last step, on a committed tree.
 */
export async function checkTypeAwareBackend(context: RunContext): Promise<ExecResult> {
  const withModule = await lintWith(context, "tsrs-lint");
  if (withModule.exitCode !== 0) return withModule;
  const cli = join(context.workspaceRoot, "packages", "aokit", "src", "cli", "main.ts");
  const removed = await context.exec(
    ["bun", cli, "remove", "tsrs", "--yes", "--json"],
    context.projectDirectory,
  );
  if (removed.exitCode !== 0) return removed;
  return lintWith(context, "tsgolint");
}
