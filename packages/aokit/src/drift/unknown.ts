import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import ignore, { type Ignore } from "ignore";

import type { Git } from "../git/git.ts";

const excludedOutsideGit = new Set(["node_modules", ".git", "dist", ".aokit"]);
const generatedOutsideGit = new Set(["bun.lock", "bun.lockb"]);
const lockfileName = "aokit.lock.json";
const coreReadmeName = "README.md";

function isExcludedOutsideGit(name: string): boolean {
  return excludedOutsideGit.has(name) || name === ".env" || name.startsWith(".env.");
}

function isGeneratedOutsideGit(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return generatedOutsideGit.has(name) || name.endsWith(".tsbuildinfo") || path === coreReadmeName;
}

/** The rules of one `.gitignore`, which apply to paths under `directory`. */
interface IgnoreScope {
  readonly directory: string;
  readonly rules: Ignore;
}

/** Whether the deepest `.gitignore` with an opinion on `path` ignores it, as git decides it. */
function isGitignored(path: string, scopes: readonly IgnoreScope[]): boolean {
  let ignored = false;
  for (const { directory, rules } of scopes) {
    const result = rules.test(directory === "" ? path : path.slice(directory.length + 1));
    if (result.ignored) ignored = true;
    if (result.unignored) ignored = false;
  }
  return ignored;
}

async function walk(
  root: string,
  relativeDirectory: string,
  outerScopes: readonly IgnoreScope[],
): Promise<string[]> {
  const entries = await readdir(join(root, relativeDirectory), { withFileTypes: true });
  const ownRules = entries.some((entry) => entry.isFile() && entry.name === ".gitignore")
    ? ignore().add(await readFile(join(root, relativeDirectory, ".gitignore"), "utf8"))
    : undefined;
  const scopes =
    ownRules === undefined
      ? outerScopes
      : [...outerScopes, { directory: relativeDirectory, rules: ownRules }];
  const nested = await Promise.all(
    entries
      .filter((entry) => !isExcludedOutsideGit(entry.name))
      .map(async (entry) => {
        const relativePath =
          relativeDirectory === "" ? entry.name : `${relativeDirectory}/${entry.name}`;
        if (entry.isDirectory()) {
          return isGitignored(`${relativePath}/`, scopes) ? [] : walk(root, relativePath, scopes);
        }
        return entry.isFile() && !isGitignored(relativePath, scopes) ? [relativePath] : [];
      }),
  );
  return nested.flat();
}

/**
 * Files in the Project that are not in `known`: from git's untracked, non-ignored list inside a
 * repository, or outside one from a walk that honors every `.gitignore` of the Project and a fixed exclusion list (which
 * also skips the root `README.md`, `bun.lock`, `bun.lockb` and `*.tsbuildinfo`). Sorted.
 */
export async function findUnknownFiles(
  dir: string,
  known: ReadonlySet<string>,
  git: Git | undefined,
): Promise<string[]> {
  const candidates =
    git === undefined
      ? (await walk(dir, "", [])).filter((path) => !isGeneratedOutsideGit(path))
      : await git.untrackedPaths(".");
  return candidates.filter((path) => path !== lockfileName && !known.has(path)).toSorted();
}
