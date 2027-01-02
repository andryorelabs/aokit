import path from "node:path";

import { type Finding, isRecord, normalizeOxlintRule } from "./diff.ts";

/**
 * What a linter process left behind.
 */
export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Pseudo rules for unused disable and enable directives, which neither linter names.
 */
export const unusedDirectiveRules = ["unused-disable-directive", "unused-enable-directive"];

const unusedDirective = /^Unused (?:eslint|oxlint)-(?<kind>disable|enable) directive/u;

function directiveRule(message: string): string | undefined {
  const kind = unusedDirective.exec(message)?.groups?.kind;
  return kind === undefined ? undefined : `unused-${kind}-directive`;
}

/**
 * Both linters exit 1 for findings; anything above that is a crash.
 */
function outputOf(linter: string, result: CommandResult): string {
  if ([0, 1].includes(result.exitCode)) return result.stdout;
  throw new Error(
    `${linter} exited with code ${result.exitCode}:\n${result.stderr || result.stdout}`,
  );
}

/**
 * Parses a linter's JSON; text that is not JSON means the linter crashed.
 */
export function jsonOf(linter: string, result: CommandResult): unknown {
  const output = outputOf(linter, result);
  try {
    return JSON.parse(output) as unknown;
  } catch (error) {
    throw new Error(`${linter} did not print JSON:\n${output}${result.stderr}`, { cause: error });
  }
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

function eslintFinding(file: string, value: unknown): Finding[] {
  const message = recordOf(value);
  if (message.fatal === true) {
    throw new Error(`ESLint could not lint ${file}: ${textOf(message.message)}`);
  }
  const rule = textOf(message.ruleId) || (directiveRule(textOf(message.message)) ?? "");
  return rule === "" || typeof message.line !== "number"
    ? []
    : [{ file, line: message.line, rule }];
}

/**
 * The files ESLint linted and its findings, from `eslint --format json`.
 */
export function parseEslintReport(
  report: unknown,
  root: string,
): { files: string[]; findings: Finding[] } {
  if (!Array.isArray(report)) throw new TypeError("ESLint's report is not an array");
  const results = report.map((result) => {
    const { filePath, messages } = recordOf(result);
    const file = path.relative(root, textOf(filePath));
    return { file, findings: listOf(messages).flatMap((value) => eslintFinding(file, value)) };
  });
  return {
    files: results.map((result) => result.file),
    findings: results.flatMap((result) => result.findings),
  };
}

function oxlintRule(code: string, message: string): string {
  if (code.includes("tsconfig-error")) throw new Error(`Oxlint crashed: ${message}`);
  if (code !== "") return normalizeOxlintRule(code);
  const rule = directiveRule(message);
  if (rule === undefined) throw new Error(`Oxlint could not lint a file: ${message}`);
  return rule;
}

/**
 * Oxlint's findings, from `oxlint --format json`.
 */
export function parseOxlintReport(report: unknown, root: string): Finding[] {
  const { diagnostics } = recordOf(report);
  if (!Array.isArray(diagnostics)) throw new TypeError("Oxlint's report has no diagnostics");
  return diagnostics.map((value) => {
    const { code, message, filename, labels } = recordOf(value);
    const { line } = recordOf(recordOf(listOf(labels)[0]).span);
    return {
      file: path.relative(root, path.resolve(root, textOf(filename))),
      line: typeof line === "number" ? line : 0,
      rule: oxlintRule(textOf(code), textOf(message)),
    };
  });
}

function isEnabled(setting: unknown): boolean {
  const severity: unknown = Array.isArray(setting) ? setting[0] : setting;
  return !new Set<unknown>([0, "off", "allow"]).has(severity);
}

const enabledNames = (rules: unknown): string[] =>
  Object.entries(recordOf(rules))
    .filter(([, setting]) => isEnabled(setting))
    .map(([name]) => name);

/**
 * The rules one `eslint --print-config` output enables.
 */
export function eslintRules(config: unknown): string[] {
  return enabledNames(recordOf(config).rules);
}

/**
 * The rules Oxlint enables, as ESLint ids. `--print-config` resolves the categories but leaves out
 * jsPlugin rules, which only the config file names.
 */
export function oxlintRules(configs: readonly unknown[]): string[] {
  return configs.flatMap((config) => {
    const { rules, overrides } = recordOf(config);
    const sections = [rules, ...listOf(overrides).map((override) => recordOf(override).rules)];
    return sections
      .flatMap((section) => enabledNames(section))
      .map((name) => normalizeOxlintRule(name));
  });
}
