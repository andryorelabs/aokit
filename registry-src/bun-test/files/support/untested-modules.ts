import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";

/**
 * Inputs for {@link findUntestedModules}. Paths are relative to the Project root, with `/`.
 */
export interface UntestedModulesInput {
  /** Source modules under a `src/` directory that hold runtime code. */
  readonly modules: readonly string[];
  /** Files that at least one test file imports. */
  readonly importedModules: ReadonlySet<string>;
  /** Files recorded in `aokit.lock.json`, which need no test. */
  readonly generatedFiles: ReadonlySet<string>;
  /** Exempted modules mapped to the reason they have no test. */
  readonly exemptions: Readonly<Record<string, string>>;
}

const scriptPattern = /\.[jt]sx?$/;
const testPattern = /[._](?:test|spec)\.[jt]sx?$/;

function listScripts(root: string, directory = ""): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
    if (entry.isDirectory()) return listScripts(root, path);
    return scriptPattern.test(entry.name) ? [path] : [];
  });
}

function transpilerFor(path: string): Bun.Transpiler {
  return new Bun.Transpiler({ loader: path.endsWith("x") ? "tsx" : "ts" });
}

function isSourceModule(root: string, path: string): boolean {
  if (!/(?:^|\/)src\//.test(path) || /(?:^|\/)(?:tests|generated)\//.test(path)) return false;
  if (testPattern.test(path) || path.endsWith(".d.ts")) return false;
  const code = transpilerFor(path).transformSync(readFileSync(join(root, path), "utf8"));
  return code.trim() !== "";
}

function resolveImport(root: string, importer: string, specifier: string): string | undefined {
  try {
    const found = Bun.resolveSync(specifier, join(root, dirname(importer)));
    return isAbsolute(found) ? relative(root, found).split("\\").join("/") : undefined;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "ResolveMessage") throw error;
    return undefined;
  }
}

function collectImports(root: string, testFiles: readonly string[]): Set<string> {
  const imported = new Set<string>();
  for (const testFile of testFiles) {
    const source = readFileSync(join(root, testFile), "utf8");
    for (const { path } of transpilerFor(testFile).scanImports(source)) {
      const resolved = resolveImport(root, testFile, path);
      if (resolved !== undefined) imported.add(resolved);
    }
  }
  return imported;
}

function readGeneratedFiles(root: string): Set<string> {
  const lockfile = join(root, "aokit.lock.json");
  if (!existsSync(lockfile)) return new Set();
  const parsed: unknown = JSON.parse(readFileSync(lockfile, "utf8"));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("files" in parsed) ||
    typeof parsed.files !== "object" ||
    parsed.files === null
  ) {
    throw new Error('aokit.lock.json has no "files" record; restore it from version control.');
  }
  return new Set(Object.keys(parsed.files));
}

/**
 * Reads the source modules, test imports and generated files of the Project at `directory`.
 */
export function readUntestedModulesInput(
  directory: string,
  exemptions: Readonly<Record<string, string>>,
): UntestedModulesInput {
  const root = realpathSync(directory);
  const scripts = listScripts(root);
  return {
    modules: scripts.filter((path) => isSourceModule(root, path)).toSorted(),
    importedModules: collectImports(
      root,
      scripts.filter((path) => testPattern.test(path)),
    ),
    generatedFiles: readGeneratedFiles(root),
    exemptions,
  };
}

function findExemptionProblem(
  input: UntestedModulesInput,
  path: string,
  reason: string,
): string | undefined {
  if (!input.modules.includes(path)) {
    return `exemption for ${path} is stale: there is no such source module`;
  }
  if (input.generatedFiles.has(path)) {
    return `exemption for ${path} is stale: aokit generated the file`;
  }
  if (input.importedModules.has(path)) return `exemption for ${path} is stale: a test imports it`;
  return reason.trim() === "" ? `exemption for ${path} has no reason` : undefined;
}

/**
 * Returns one message per untested module, stale exemption and exemption without a reason.
 */
export function findUntestedModules(input: UntestedModulesInput): string[] {
  const untested = input.modules
    .filter(
      (path) =>
        !input.importedModules.has(path) &&
        !input.generatedFiles.has(path) &&
        !Object.hasOwn(input.exemptions, path),
    )
    .map((path) => `${path} is not imported by any test and has no exemption`);
  const exemptions = Object.entries(input.exemptions).flatMap(
    ([path, reason]) => findExemptionProblem(input, path, reason) ?? [],
  );
  return [...untested, ...exemptions];
}
