import { mergePackageJson } from "../patchers/package-json/index.ts";
import { EngineError } from "./errors.ts";
import type { OpVfs } from "./ops.ts";
import { type FileContent, compareByCodepoint } from "./vfs.ts";

/** The root scripts the Engine composes; no Module may write them. */
export const composedNames = ["check", "fix", "ci:local"] as const;

type ComposedName = (typeof composedNames)[number];

/** The root `package.json`, the only one that receives composed scripts. */
export const rootPackagePath = "package.json";

/** `lint:*` scripts that change files or need more than the working tree, so `check` skips them. */
const lintOutsideCheck: ReadonlySet<string> = new Set(["lint:fix", "lint:docs", "lint:commits"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The string scripts of `package.json` content; none for a missing or empty file. */
export function scriptsOf(content: FileContent | undefined): Record<string, string> {
  if (typeof content !== "string" || content.trim() === "") {
    return {};
  }
  const parsed: unknown = JSON.parse(content);
  const scripts = isRecord(parsed) ? parsed.scripts : undefined;
  return Object.fromEntries(
    Object.entries(isRecord(scripts) ? scripts : {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function runAll(names: readonly string[]): string {
  return names.map((name) => `bun run ${name}`).join(" && ");
}

/**
 * Composes `check`, `fix` and `ci:local` from the scripts that exist. A script with no part is left
 * out, and the result does not depend on the order of `scripts`. See ADR-0036.
 */
export function composeScripts(
  scripts: Readonly<Record<string, string>>,
): Partial<Record<ComposedName, string>> {
  const names = Object.keys(scripts).toSorted(compareByCodepoint);
  const existing = (...wanted: readonly string[]): string[] =>
    wanted.filter((name) => names.includes(name));

  const check = [
    ...existing("typecheck"),
    ...names.filter((name) => name.endsWith(":typecheck")),
    ...existing("lint"),
    ...names.filter(
      (name) =>
        name.startsWith("lint:") && !name.endsWith(":typecheck") && !lintOutsideCheck.has(name),
    ),
    ...existing("format:check", "knip"),
  ];
  const fix = existing("format:write", "lint:fix");
  const hasCheck = check.length > 0 || names.includes("check");
  const verify = [...(hasCheck ? ["check"] : []), ...existing("lint:docs", "test", "lint:commits")];

  return {
    ...(check.length > 0 ? { check: runAll(check) } : {}),
    ...(fix.length > 0 ? { fix: runAll(fix) } : {}),
    ...(hasCheck || names.includes("test")
      ? { "ci:local": `bun install --frozen-lockfile && ${runAll(verify)}` }
      : {}),
  };
}

/**
 * Writes the composed scripts into the root `package.json`. A script that is already there is an
 * owner's value, since no Module may write one, and stays as it is.
 */
export function applyComposedScripts(vfs: OpVfs): void {
  const content = vfs.read(rootPackagePath);
  if (typeof content !== "string") {
    return;
  }
  const existing = scriptsOf(content);
  const missing = Object.entries(composeScripts(existing)).filter(([name]) => !(name in existing));
  if (missing.length > 0) {
    vfs.write(rootPackagePath, mergePackageJson(content, { scripts: Object.fromEntries(missing) }));
  }
}

/** Fails when a Module's write to the root `package.json` sets or changes a composed script. */
export function assertNoComposedScriptWritten(
  module: string,
  before: FileContent | undefined,
  after: FileContent | undefined,
): void {
  const previous = scriptsOf(before);
  const next = scriptsOf(after);
  const written = composedNames.find(
    (name) => next[name] !== undefined && next[name] !== previous[name],
  );
  if (written !== undefined) {
    throw new EngineError(
      "engine.reserved-script",
      `Module "${module}" writes the root script "${written}", which aokit composes. Give the Module's script another name; a \`lint:<name>\` script joins \`check\` by itself.`,
      [module],
    );
  }
}
