import type { RunRecord, SuiteReport } from "./suite.ts";
import { variants } from "./variants.ts";

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function passedOf(runs: readonly RunRecord[]): string {
  const graded = runs.filter((run) => run.status === "passed" || run.status === "failed");
  return `${graded.filter((run) => run.status === "passed").length}/${graded.length}`;
}

function summarize(variant: string, runs: readonly RunRecord[]): string {
  const ran = runs.filter((run) => run.status === "passed" || run.status === "failed");
  const count = (status: RunRecord["status"]) => runs.filter((run) => run.status === status).length;
  return [
    `${variant}: passed ${passedOf(runs)}`,
    `mean cost $${mean(ran.map((run) => run.costUsd)).toFixed(2)}`,
    `mean turns ${mean(ran.map((run) => run.turns)).toFixed(1)}`,
    `grader errors ${count("grader-error")}`,
    `run errors ${count("run-error")}`,
    `skipped ${count("skipped")}`,
  ].join(", ");
}

/** A short text comparison of the variants: one line each, then the passes per task. */
export function compareVariants(report: SuiteReport): string {
  const present = variants.filter((variant) => report.runs.some((run) => run.variant === variant));
  const of = (variant: string, task?: string) =>
    report.runs.filter(
      (run) => run.variant === variant && (task === undefined || run.task === task),
    );
  const tasks = [...new Set(report.runs.map((run) => run.task))];
  return [
    ...present.map((variant) => summarize(variant, of(variant))),
    "",
    ...tasks.map(
      (task) =>
        `${task}: ${present.map((variant) => `${variant} ${passedOf(of(variant, task))}`).join(", ")}`,
    ),
    "",
    `spent $${report.spentUsd.toFixed(2)} of $${report.totalBudgetUsd.toFixed(2)}`,
  ].join("\n");
}
