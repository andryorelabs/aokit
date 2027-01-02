import { isDeepStrictEqual } from "node:util";

/**
 * One reference rule. `owner` is the Module that must enable it with `options`.
 * `reason` without `owner` accepts that no Module enables it; `reason` with
 * `owner` accepts that the owner enables it with other options.
 */
export interface ReferenceRule {
  readonly rule: string;
  readonly options?: readonly unknown[] | undefined;
  readonly owner?: string | undefined;
  readonly reason?: string | undefined;
}

/**
 * The rule tables of `oxlint --print-config`: a setting is a severity, or a
 * severity followed by the list of rule options.
 */
export interface ResolvedRules {
  readonly rules?: Readonly<Record<string, unknown>>;
  readonly overrides?: readonly { readonly rules?: Readonly<Record<string, unknown>> }[];
}

/** One reference rule the resolved config does not account for. */
export interface RuleGap {
  rule: string;
  kind: "missing" | "options" | "blank-reason" | "duplicate";
  owner?: string;
}

/** Rules a config adds to, drops from, or sets differently than the reference. */
export interface RuleDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

const pluginAliases: readonly (readonly [string, string])[] = [
  ["eslint/", ""],
  ["@typescript-eslint/", "typescript/"],
  ["typescript-eslint/", "typescript/"],
  ["jsx_a11y/", "jsx-a11y/"],
  ["@next/next/", "nextjs/"],
  ["react-hooks/", "react/"],
];

/** Narrows an unknown value to an object with string keys. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A rule setting as a list: a bare severity becomes a one-item list. */
export function toList(setting: unknown): readonly unknown[] {
  return Array.isArray(setting) ? setting : [setting];
}

/** Spells a rule id the way the reference does, so `eslint/no-var` is `no-var`. */
export function normalizeRuleId(rule: string): string {
  const alias = pluginAliases.find(([prefix]) => rule.startsWith(prefix));
  return alias === undefined ? rule : `${alias[1]}${rule.slice(alias[0].length)}`;
}

const offSeverities: ReadonlySet<unknown> = new Set(["off", "allow", 0]);

/**
 * The options of every enabled rule. The top-level setting wins, and an override
 * only supplies a rule the top level does not enable, so options meant for a
 * narrower set of files never stand in for the ones the Project runs with.
 */
function enabledRules(resolved: ResolvedRules): Map<string, unknown> {
  const enabled = new Map<string, unknown>();
  const tables = [resolved.rules, ...(resolved.overrides ?? []).map((override) => override.rules)];
  for (const table of tables) {
    for (const [rawRule, setting] of Object.entries(table ?? {})) {
      const rule = normalizeRuleId(rawRule);
      const [severity, options = []] = toList(setting);
      if (!offSeverities.has(severity) && !enabled.has(rule)) enabled.set(rule, options);
    }
  }
  return enabled;
}

function findGap(
  entry: ReferenceRule,
  enabled: ReadonlyMap<string, unknown>,
): RuleGap["kind"] | undefined {
  const { owner, reason } = entry;
  if (reason === undefined ? owner === undefined : reason.trim() === "") return "blank-reason";
  if (owner === undefined) return undefined;
  const rule = normalizeRuleId(entry.rule);
  if (!enabled.has(rule)) return "missing";
  if (reason !== undefined) return undefined;
  return isDeepStrictEqual(enabled.get(rule), entry.options ?? []) ? undefined : "options";
}

/** Names every reference rule that is neither enabled as recorded nor accepted with a reason. */
export function checkRuleCoverage(
  reference: readonly ReferenceRule[],
  resolved: ResolvedRules,
): RuleGap[] {
  const enabled = enabledRules(resolved);
  const seen = new Set<string>();
  return reference.flatMap((entry) => {
    const rule = normalizeRuleId(entry.rule);
    const kind = seen.has(rule) ? "duplicate" : findGap(entry, enabled);
    seen.add(rule);
    if (kind === undefined) return [];
    return [entry.owner === undefined ? { rule, kind } : { rule, kind, owner: entry.owner }];
  });
}

/**
 * Compares a config with the reference, accepted rules included. Options are
 * compared only where the reference records an owner, as accepted rules have none.
 */
export function diffRules(reference: readonly ReferenceRule[], resolved: ResolvedRules): RuleDiff {
  const enabled = enabledRules(resolved);
  const known = new Map(reference.map((entry) => [normalizeRuleId(entry.rule), entry]));
  const diff: RuleDiff = { added: [], removed: [], changed: [] };
  for (const rule of enabled.keys()) {
    if (!known.has(rule)) diff.added.push(rule);
  }
  for (const [rule, entry] of known) {
    if (!enabled.has(rule)) diff.removed.push(rule);
    else if (
      entry.owner !== undefined &&
      !isDeepStrictEqual(enabled.get(rule), entry.options ?? [])
    ) {
      diff.changed.push(rule);
    }
  }
  return diff;
}
