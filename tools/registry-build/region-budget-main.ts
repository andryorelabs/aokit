import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { compileModule } from "@aokit/module";

import { checkRegionBudget, type RegionProblem } from "./region-budget.ts";

const moduleSourceFile = "module.ts";
const registrySources = join(import.meta.dir, "..", "..", "registry-src");
const args = process.argv.slice(2);

/** Raised when a requested name is not a Module directory. */
export class UnknownModuleError extends Error {
  constructor(names: readonly string[]) {
    super(`check:regions: unknown Module ${names.join(", ")}`);
    this.name = "UnknownModuleError";
  }
}

/** Raised unless the arguments are either Module names or `--all`. */
export class RegionSelectionError extends Error {
  constructor() {
    super("check:regions: pass Module names or --all, not both");
    this.name = "RegionSelectionError";
  }
}

async function listModules(sourceDir: string): Promise<string[]> {
  const entries = await readdir(sourceDir, { withFileTypes: true });
  const directories = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const hasManifest = await Promise.all(
    directories.map((name) => Bun.file(join(sourceDir, name, moduleSourceFile)).exists()),
  );
  return directories.filter((_name, index) => hasManifest[index]).toSorted();
}

async function selectModules(argv: readonly string[], sourceDir: string): Promise<string[]> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    options: { all: { type: "boolean" } },
    allowPositionals: true,
  });
  const all = values.all === true;
  if (all === positionals.length > 0) throw new RegionSelectionError();
  const known = await listModules(sourceDir);
  if (all) return known;
  const unknown = positionals.filter((name) => !known.includes(name));
  if (unknown.length > 0) throw new UnknownModuleError(unknown);
  return positionals;
}

/** Checks the Region budget of the Modules that `argv` selects below `sourceDir`. */
export async function checkSelectedRegions(
  argv: readonly string[],
  sourceDir: string,
): Promise<RegionProblem[]> {
  const names = await selectModules(argv, sourceDir);
  const compiled = await Promise.all(
    names.map((name) => compileModule(join(sourceDir, name, moduleSourceFile))),
  );
  return checkRegionBudget(compiled.map(({ manifest }) => manifest));
}

/** Reports each problem and returns the process exit code. */
export async function runRegionCheck(
  argv: readonly string[],
  sourceDir: string,
  report: (line: string) => void,
): Promise<number> {
  const problems = await checkSelectedRegions(argv, sourceDir);
  for (const { module, rule, actual, limit } of problems) {
    report(`${module}: ${rule} is ${actual}, limit ${limit}`);
  }
  return problems.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(await runRegionCheck(args, registrySources, console.error));
