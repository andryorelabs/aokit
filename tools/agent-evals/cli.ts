import { parseArgs } from "node:util";

import type { Exec } from "../real-build/run.ts";
import { compareVariants } from "./compare.ts";
import { type SuiteOptions, assertNotCi, maximumCostUsd, runSuite } from "./suite.ts";
import { createTasks } from "./tasks.ts";
import { variants } from "./variants.ts";

const usage = [
  "usage: bun run agent-evals [--yes] [--runs <n>] [--run-budget <usd>] [--total-budget <usd>]",
  "  [--tasks a,b] [--variants full,no-regions,no-skills] [--model <name>]",
  "  [--directory <path>] [--registry <path>]",
].join("\n");

/** What the command reaches the outside world through. */
export interface CliContext {
  readonly exec: Exec;
  readonly env: SuiteOptions["env"];
  readonly workspaceRoot: string;
  readonly write: (text: string) => void;
}

function positive(value: string, flag: string, kind: "integer" | "amount"): number {
  const parsed = Number(value);
  const valid = kind === "integer" ? Number.isInteger(parsed) : Number.isFinite(parsed);
  if (!valid || parsed <= 0) {
    throw new Error(`--${flag} needs a positive ${kind}, got "${value}"\n${usage}`);
  }
  return parsed;
}

function select<Item>(
  all: readonly Item[],
  names: string | undefined,
  nameOf: (item: Item) => string,
): Item[] {
  if (names === undefined) return [...all];
  return names.split(",").map((name) => {
    const found = all.find((item) => nameOf(item) === name);
    if (found === undefined) throw new Error(`unknown name "${name}"\n${usage}`);
    return found;
  });
}

function parseOptions(argv: readonly string[], context: CliContext) {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      yes: { type: "boolean", default: false },
      runs: { type: "string", default: "3" },
      "run-budget": { type: "string", default: "0.5" },
      "total-budget": { type: "string", default: "10" },
      tasks: { type: "string" },
      variants: { type: "string" },
      model: { type: "string" },
      directory: { type: "string" },
      registry: { type: "string" },
    },
  });
  const options: SuiteOptions = {
    tasks: select(createTasks(context.exec), values.tasks, (task) => task.id),
    variants: select(variants, values.variants, (variant) => variant),
    runs: positive(values.runs, "runs", "integer"),
    runBudgetUsd: positive(values["run-budget"], "run-budget", "amount"),
    totalBudgetUsd: positive(values["total-budget"], "total-budget", "amount"),
    workspaceRoot: context.workspaceRoot,
    env: context.env,
    log: (line) => {
      context.write(`${line}\n`);
    },
    ...(values.model === undefined ? {} : { model: values.model }),
    ...(values.directory === undefined ? {} : { directory: values.directory }),
    ...(values.registry === undefined ? {} : { registry: values.registry }),
  };
  return { yes: values.yes, options };
}

function describePlan(options: SuiteOptions): string {
  const runs = options.tasks.length * options.variants.length * options.runs;
  return [
    `tasks: ${options.tasks.map((task) => task.id).join(", ")}`,
    `variants: ${options.variants.join(", ")}`,
    `runs: ${runs} (${options.runs} per task and variant)`,
    `budget: $${options.runBudgetUsd.toFixed(2)} per run, $${options.totalBudgetUsd.toFixed(2)} in total`,
    `maximum cost: $${maximumCostUsd(options).toFixed(2)}`,
  ].join("\n");
}

/**
 * Runs the command and resolves with its exit code: 0 when it ran or only printed the plan, 1 when
 * the tool itself failed on a run. A failed task is a result, not an error.
 */
export async function runCli(argv: readonly string[], context: CliContext): Promise<number> {
  assertNotCi(context.env);
  const { yes, options } = parseOptions(argv, context);
  context.write(`${describePlan(options)}\n`);
  if (!yes) {
    context.write("nothing ran; pass --yes to spend this\n");
    return 0;
  }
  const report = await runSuite(options, context.exec);
  context.write(`\n${compareVariants(report)}\nreport: ${report.reportPath}\n`);
  const broken = report.runs.some(
    (run) => run.status === "grader-error" || run.status === "run-error",
  );
  return broken ? 1 : 0;
}
