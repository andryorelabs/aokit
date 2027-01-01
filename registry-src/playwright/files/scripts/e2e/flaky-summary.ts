import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";

const resultsPath = "test-results/results.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((entry) => isRecord(entry)) : [];
}

/** One line for each flaky test in a suite of the Playwright JSON report and in its suites. */
function flakyLines(suite: Record<string, unknown>): string[] {
  const own = records(suite.specs).flatMap((spec) =>
    records(spec.tests)
      .filter((run) => run.status === "flaky")
      .map(
        (run) =>
          `- \`${String(spec.file)}:${String(spec.line)}\` ${String(spec.title)} (${String(run.projectName)})`,
      ),
  );
  return [...own, ...records(suite.suites).flatMap((child) => flakyLines(child))];
}

/** The Markdown summary of the flaky tests in a Playwright JSON report. */
export function summarizeFlaky(report: unknown): string {
  const lines = records(isRecord(report) ? report.suites : undefined).flatMap((suite) =>
    flakyLines(suite),
  );
  if (lines.length === 0) return "## Flaky tests\n\nNo flaky tests.\n";
  const count = lines.length === 1 ? "1 flaky test" : `${lines.length} flaky tests`;
  return `## Flaky tests\n\n${count}, each passed only on a retry:\n\n${lines.join("\n")}\n`;
}

async function readResults(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Appends the summary of the last run in `directory` to `summaryFile`, the GitHub job summary,
 * or prints it when there is none. A run without results is not a failure.
 */
export async function reportFlaky(
  directory: string,
  summaryFile: string | undefined,
  write: (message: string) => void,
): Promise<void> {
  const results = await readResults(join(directory, resultsPath));
  const summary =
    results === undefined
      ? `## Flaky tests\n\nNo results file at ${resultsPath}.\n`
      : summarizeFlaky(JSON.parse(results));
  if (summaryFile === undefined) write(summary);
  else await appendFile(summaryFile, summary);
}

if (import.meta.main) {
  await reportFlaky(".", process.env.GITHUB_STEP_SUMMARY, (message) => {
    process.stdout.write(message);
  });
}
