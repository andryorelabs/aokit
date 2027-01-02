/**
 * One lint finding. `rule` is the ESLint rule id.
 */
export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

/**
 * A documented difference. Without `line` it covers every line of that rule in the file.
 */
export interface AcceptedEntry {
  readonly file: string;
  readonly line?: number;
  readonly rule: string;
  readonly reason: string;
}

/**
 * Two finding sets split by `(file, line, rule)`; `relocated` pairs differ only by a few lines.
 */
export interface FindingsDiff {
  readonly common: Finding[];
  readonly eslintOnly: Finding[];
  readonly oxlintOnly: Finding[];
  readonly relocated: { eslint: Finding; oxlint: Finding }[];
}

/**
 * A finding only one linter reports.
 */
export type OneSidedFinding = Finding & { readonly linter: "eslint" | "oxlint" };

/**
 * What `accepted.json` leaves unexplained, what it explains, and its entries that match nothing.
 */
export interface AcceptedResult {
  readonly unexplained: OneSidedFinding[];
  readonly explained: (OneSidedFinding & { readonly reason: string })[];
  readonly stale: AcceptedEntry[];
}

const relocationWindow = 3;

const keyOf = (finding: Finding): string => `${finding.file}:${finding.line}:${finding.rule}`;

const byPosition = (left: Finding, right: Finding): number =>
  left.file.localeCompare(right.file) ||
  left.line - right.line ||
  left.rule.localeCompare(right.rule);

function uniqueSorted(findings: readonly Finding[]): Finding[] {
  const unique = new Map(findings.map((finding) => [keyOf(finding), finding]));
  return unique.values().toArray().toSorted(byPosition);
}

function nearestMatch(finding: Finding, candidates: readonly Finding[]): Finding | undefined {
  const distance = (candidate: Finding): number => Math.abs(candidate.line - finding.line);
  const matches = candidates.filter(
    (candidate) =>
      candidate.file === finding.file &&
      candidate.rule === finding.rule &&
      distance(candidate) <= relocationWindow,
  );
  return matches.toSorted((left, right) => distance(left) - distance(right))[0];
}

function pairRelocated(
  eslintOnly: readonly Finding[],
  oxlintOnly: readonly Finding[],
): FindingsDiff["relocated"] {
  const remaining = new Set(oxlintOnly);
  const pairs: FindingsDiff["relocated"] = [];
  for (const eslint of eslintOnly) {
    const oxlint = nearestMatch(eslint, [...remaining]);
    if (oxlint === undefined) continue;
    remaining.delete(oxlint);
    pairs.push({ eslint, oxlint });
  }
  return pairs;
}

/**
 * Compares the findings of both linters. Duplicates collapse and every list comes back sorted.
 */
export function diffFindings(eslint: readonly Finding[], oxlint: readonly Finding[]): FindingsDiff {
  const eslintUnique = uniqueSorted(eslint);
  const oxlintUnique = uniqueSorted(oxlint);
  const eslintKeys = new Set(eslintUnique.map((finding) => keyOf(finding)));
  const oxlintKeys = new Set(oxlintUnique.map((finding) => keyOf(finding)));
  const eslintOnly = eslintUnique.filter((finding) => !oxlintKeys.has(keyOf(finding)));
  const oxlintOnly = oxlintUnique.filter((finding) => !eslintKeys.has(keyOf(finding)));
  const relocated = pairRelocated(eslintOnly, oxlintOnly);
  const paired = new Set(relocated.flatMap((pair) => [pair.eslint, pair.oxlint]));
  return {
    common: eslintUnique.filter((finding) => oxlintKeys.has(keyOf(finding))),
    eslintOnly: eslintOnly.filter((finding) => !paired.has(finding)),
    oxlintOnly: oxlintOnly.filter((finding) => !paired.has(finding)),
    relocated,
  };
}

const isCovering = (entry: AcceptedEntry, finding: Finding): boolean =>
  entry.file === finding.file &&
  entry.rule === finding.rule &&
  (entry.line === undefined || entry.line === finding.line);

/**
 * Applies the accepted differences to the one-sided findings of a diff.
 */
export function applyAccepted(
  diff: FindingsDiff,
  accepted: readonly AcceptedEntry[],
): AcceptedResult {
  const oneSided: OneSidedFinding[] = [
    ...diff.eslintOnly.map((finding) => ({ ...finding, linter: "eslint" as const })),
    ...diff.oxlintOnly.map((finding) => ({ ...finding, linter: "oxlint" as const })),
  ];
  const unexplained: OneSidedFinding[] = [];
  const explained: AcceptedResult["explained"] = [];
  for (const finding of oneSided) {
    const entry = accepted.find((candidate) => isCovering(candidate, finding));
    if (entry === undefined) unexplained.push(finding);
    else explained.push({ ...finding, reason: entry.reason });
  }
  const stale = accepted.filter((entry) =>
    oneSided.every((finding) => !isCovering(entry, finding)),
  );
  return { unexplained, explained, stale };
}

/**
 * Whether a parsed JSON value is an object with keys.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEntry(value: unknown, index: number): AcceptedEntry {
  const label = `accepted.json entry ${index}`;
  if (!isRecord(value)) throw new TypeError(`${label} must be an object`);
  const { file, line, rule, reason } = value;
  if (typeof file !== "string" || typeof rule !== "string") {
    throw new TypeError(`${label} needs a string "file" and "rule"`);
  }
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new TypeError(`${label} needs a non-empty "reason"`);
  }
  if (line === undefined) return { file, rule, reason };
  if (typeof line !== "number") throw new TypeError(`${label} "line" must be a number`);
  return { file, line, rule, reason };
}

/**
 * Reads `accepted.json`. A difference is never accepted without a reason.
 */
export function parseAccepted(text: string): AcceptedEntry[] {
  const document: unknown = JSON.parse(text);
  if (!Array.isArray(document)) throw new TypeError("accepted.json must be a JSON array");
  return document.map((value, index) => parseEntry(value, index));
}

const pluginAliases = new Map([
  ["eslint", ""],
  ["eslint-js", ""],
  ["typescript", "@typescript-eslint"],
  ["typescript-eslint", "@typescript-eslint"],
  ["typescript-js", "@typescript-eslint"],
  ["next", "@next/next"],
  ["nextjs", "@next/next"],
  ["next-js", "@next/next"],
  ["unicorn-js", "unicorn"],
  ["react-hooks-js", "react-hooks"],
  ["jsx-a11y-js", "jsx-a11y"],
]);

const reactHooksRules = [
  "config",
  "error-boundaries",
  "exhaustive-deps",
  "gating",
  "globals",
  "immutability",
  "incompatible-library",
  "preserve-manual-memoization",
  "purity",
  "refs",
  "rules-of-hooks",
  "set-state-in-effect",
  "set-state-in-render",
  "static-components",
  "unsupported-syntax",
  "use-memo",
];

/**
 * Core rules that ESLint runs through their `@typescript-eslint` extension.
 */
const extensionRules = [
  "no-array-constructor",
  "no-empty-function",
  "no-implied-eval",
  "no-unused-expressions",
  "no-unused-vars",
  "no-useless-constructor",
  "prefer-promise-reject-errors",
  "require-await",
];

const ruleAliases = new Map([
  ...reactHooksRules.map((rule) => [`react/${rule}`, `react-hooks/${rule}`] as const),
  ...extensionRules.map((rule) => [rule, `@typescript-eslint/${rule}`] as const),
  ...["no-unlimited-disable", "no-unused-enable", "require-description"].map(
    (rule) => [`local/${rule}`, `@eslint-community/eslint-comments/${rule}`] as const,
  ),
]);

/**
 * The ESLint id of an Oxlint rule, given as `plugin(rule)` or `plugin/rule`.
 */
export function normalizeOxlintRule(name: string): string {
  const code = /^(?<plugin>[^()]+)\((?<rule>.+)\)$/u.exec(name)?.groups;
  const path = code === undefined ? name : `${code.plugin}/${code.rule}`;
  const slash = path.lastIndexOf("/");
  const plugin = path.slice(0, Math.max(slash, 0));
  const alias = pluginAliases.get(plugin) ?? plugin;
  const renamed = alias === "" ? path.slice(slash + 1) : `${alias}/${path.slice(slash + 1)}`;
  return ruleAliases.get(renamed) ?? renamed;
}
