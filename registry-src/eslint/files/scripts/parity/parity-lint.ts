import { readFile } from "node:fs/promises";
import path from "node:path";

import { applyAccepted, diffFindings, type Finding, parseAccepted } from "./diff.ts";
import {
  type CommandResult,
  eslintRules,
  jsonOf,
  oxlintRules,
  parseEslintReport,
  parseOxlintReport,
  unusedDirectiveRules,
} from "./linters.ts";

/**
 * What `parity:lint` needs from outside: the project, its Oxlint config and a process runner.
 */
export interface ParityOptions {
  readonly root: string;
  readonly oxlintConfig: string;
  readonly run: (argv: readonly string[]) => Promise<CommandResult>;
}

/**
 * The report to print, and 0 for parity, 1 for a difference, 2 for an error.
 */
export interface ParityOutcome {
  readonly exitCode: 0 | 1 | 2;
  readonly output: string;
}

const acceptedPath = "parity/accepted.json";

/**
 * Oxlint does not lint `.astro` templates, so only script files are compared.
 */
const scriptFile = /\.[cm]?[jt]sx?$/u;

function oxlintCommand(options: ParityOptions, extra: readonly string[]): string[] {
  return [
    path.join(options.root, "node_modules", ".bin", "oxlint"),
    "--config",
    options.oxlintConfig,
    "--ignore-pattern",
    "**/node_modules/**",
    "--ignore-pattern",
    "**/generated/**",
    ...extra,
  ];
}

function eslintCommand(options: ParityOptions, extra: readonly string[]): string[] {
  return [path.join(options.root, "node_modules", ".bin", "eslint"), ...extra];
}

async function sharedFiles(
  options: ParityOptions,
  eslintFiles: readonly string[],
): Promise<Set<string>> {
  const listed = await options.run(oxlintCommand(options, ["--debug=files", "."]));
  if (listed.exitCode !== 0) {
    throw new Error(`Oxlint could not list its files:\n${listed.stderr || listed.stdout}`);
  }
  const lines = listed.stdout.split("\n").filter((line) => line !== "");
  const oxlintFiles = new Set(
    lines.map((line) => path.relative(options.root, path.resolve(options.root, line))),
  );
  const shared = eslintFiles.filter((file) => scriptFile.test(file) && oxlintFiles.has(file));
  if (shared.length === 0) throw new Error("ESLint and Oxlint lint no file in common");
  return new Set(shared);
}

/**
 * ESLint resolves rules per file, so one file of each extension is asked.
 */
async function eslintEnabled(
  options: ParityOptions,
  files: ReadonlySet<string>,
): Promise<Set<string>> {
  const samples = new Map([...files].map((file) => [path.extname(file), file]));
  const configs = await Promise.all(
    samples.values().map(async (file) => {
      const printed = await options.run(eslintCommand(options, ["--print-config", file]));
      return jsonOf("ESLint", printed);
    }),
  );
  return new Set(configs.flatMap((config) => eslintRules(config)));
}

async function oxlintEnabled(options: ParityOptions): Promise<Set<string>> {
  const printed = await options.run(oxlintCommand(options, ["--print-config"]));
  const written = await readFile(path.resolve(options.root, options.oxlintConfig), "utf8");
  return new Set(oxlintRules([jsonOf("Oxlint", printed), JSON.parse(written) as unknown]));
}

const location = (finding: Finding): string => `${finding.file}:${finding.line} ${finding.rule}`;

async function compare(options: ParityOptions): Promise<ParityOutcome> {
  const accepted = parseAccepted(await readFile(path.join(options.root, acceptedPath), "utf8"));
  const eslintRun = await options.run(eslintCommand(options, ["--format", "json", "."]));
  const eslint = parseEslintReport(jsonOf("ESLint", eslintRun), options.root);
  const files = await sharedFiles(options, eslint.files);
  const oxlintRun = await options.run(
    oxlintCommand(options, ["--type-aware", "--format", "json", "."]),
  );
  const oxlint = parseOxlintReport(jsonOf("Oxlint", oxlintRun), options.root);
  const [inEslint, inOxlint] = await Promise.all([
    eslintEnabled(options, files),
    oxlintEnabled(options),
  ]);
  const compared = inEslint.intersection(inOxlint);
  const skipped = inEslint.union(inOxlint).size - compared.size;
  const ruleCount = compared.size;
  for (const rule of unusedDirectiveRules) compared.add(rule);
  const isInScope = (finding: Finding): boolean =>
    files.has(finding.file) && compared.has(finding.rule);
  const diff = diffFindings(
    eslint.findings.filter((finding) => isInScope(finding)),
    oxlint.filter((finding) => isInScope(finding)),
  );
  const { unexplained, explained, stale } = applyAccepted(diff, accepted);
  const lines = [
    `Compared ${ruleCount} rules on ${files.size} files; skipped ${skipped} rules enabled in only one linter.`,
    `${diff.common.length} common, ${diff.relocated.length} relocated, ${explained.length} accepted, ${unexplained.length} unexplained, ${stale.length} stale.`,
    ...unexplained.map((finding) => `only ${finding.linter}: ${location(finding)}`),
    ...stale.map(
      (entry) =>
        `stale accepted entry: ${entry.file}${entry.line === undefined ? "" : `:${entry.line}`} ${entry.rule}`,
    ),
  ];
  const isClean = unexplained.length === 0 && stale.length === 0;
  return { exitCode: isClean ? 0 : 1, output: lines.join("\n") };
}

/**
 * Compares what ESLint and Oxlint find on the files and rules they share.
 */
export async function parityLint(options: ParityOptions): Promise<ParityOutcome> {
  try {
    return await compare(options);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { exitCode: 2, output: `parity:lint failed: ${reason}` };
  }
}

/**
 * Runs a command and collects what it printed.
 */
export async function spawnCommand(argv: readonly string[]): Promise<CommandResult> {
  const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

/**
 * Prints the parity report of the project in `root` and returns the exit code.
 */
export async function main(root: string, oxlintConfig = ".oxlintrc.json"): Promise<number> {
  const { exitCode, output } = await parityLint({ root, oxlintConfig, run: spawnCommand });
  console.log(output);
  return exitCode;
}

if (import.meta.main) process.exitCode = await main(process.cwd(), process.argv[2]);
