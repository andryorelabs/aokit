import { join, resolve } from "node:path";

import { checkRuleCoverage, diffRules, isRecord, type ReferenceRule } from "./coverage";
import { resolveConfig } from "./resolve";

/** Inputs of {@link runParityRules}. */
export interface ParityRulesOptions {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly reference: readonly ReferenceRule[];
  readonly print: (line: string) => void;
}

function isReferenceRule(value: unknown): value is ReferenceRule {
  if (!isRecord(value) || typeof value.rule !== "string") return false;
  const { options, owner, reason } = value;
  return (
    (options === undefined || Array.isArray(options)) &&
    (owner === undefined || typeof owner === "string") &&
    (reason === undefined || typeof reason === "string")
  );
}

/** Reads the committed rule reference. */
export async function loadReference(
  path = join(import.meta.dir, "reference.json"),
): Promise<ReferenceRule[]> {
  const entries: unknown = await Bun.file(path).json();
  if (!Array.isArray(entries) || !entries.every(isReferenceRule)) {
    throw new Error(`${path} is not a list of reference rules`);
  }
  return entries;
}

/**
 * Prints how an Oxlint config differs from the reference. Returns 1 when a
 * reference rule is unaccounted for, and 2 when the config cannot be read.
 */
export async function runParityRules(options: ParityRulesOptions): Promise<number> {
  const { args, cwd, reference, print } = options;
  const [configPath, ...extra] = args;
  if (configPath === undefined || extra.length > 0) {
    print("usage: bun run parity:rules <oxlint config>");
    return 2;
  }
  try {
    const resolved = await resolveConfig(resolve(cwd, configPath));
    const { added, removed, changed } = diffRules(reference, resolved);
    const gaps = checkRuleCoverage(reference, resolved);
    for (const rule of added) print(`new: ${rule}`);
    for (const rule of removed) print(`removed: ${rule}`);
    for (const rule of changed) print(`changed: ${rule}`);
    for (const { kind, rule, owner } of gaps) {
      print(`gap ${kind}: ${rule}${owner === undefined ? "" : ` (${owner})`}`);
    }
    print(
      `${added.length} new, ${removed.length} removed, ${changed.length} changed, ${gaps.length} gaps`,
    );
    return gaps.length === 0 ? 0 : 1;
  } catch (error) {
    print(error instanceof Error ? error.message : String(error));
    return 2;
  }
}
