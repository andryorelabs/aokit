import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

/**
 * The staged files, split by whether the working tree holds more changes to them.
 */
export interface StagedFixPlan {
  readonly full: string[];
  readonly partial: string[];
}

/**
 * Separates the staged files whose unstaged changes must be set aside during the fix.
 */
export function planStagedFix(
  staged: readonly string[],
  unstaged: readonly string[],
): StagedFixPlan {
  const changed = new Set(unstaged);
  return {
    full: staged.filter((path) => !changed.has(path)),
    partial: staged.filter((path) => changed.has(path)),
  };
}

/**
 * What the working tree holds at a path.
 */
type Entry =
  | { readonly kind: "missing" }
  | { readonly kind: "symlink"; readonly target: string }
  | { readonly kind: "file"; readonly content: Buffer; readonly mode: number };

type FileEntry = Extract<Entry, { kind: "file" }>;

/**
 * Reads a path without following links. Git would delete anything else that stands in the way of a
 * staged file, such as a directory of untracked files, so that is refused.
 */
function readEntry(directory: string, path: string): Entry {
  const refuse = (current: string): never => {
    throw new Error(`"${current}" stands in the place of the staged file "${path}"`);
  };
  const segments = path.split("/");
  for (let depth = 1; depth < segments.length; depth += 1) {
    const parent = segments.slice(0, depth).join("/");
    const stats = lstatSync(nodePath.join(directory, parent), { throwIfNoEntry: false });
    if (stats === undefined) return { kind: "missing" };
    if (!stats.isDirectory()) return refuse(parent);
  }
  const location = nodePath.join(directory, path);
  const stats = lstatSync(location, { throwIfNoEntry: false });
  if (stats === undefined) return { kind: "missing" };
  if (stats.isSymbolicLink()) return { kind: "symlink", target: readlinkSync(location) };
  if (!stats.isFile()) return refuse(path);
  return { kind: "file", content: readFileSync(location), mode: stats.mode & 0o777 };
}

function readFile(directory: string, path: string): FileEntry {
  const entry = readEntry(directory, path);
  if (entry.kind !== "file") throw new Error(`"${path}" is no longer a file`);
  return entry;
}

function isSameEntry(left: Entry, right: Entry): boolean {
  if (left.kind === "file" && right.kind === "file") {
    return left.mode === right.mode && left.content.equals(right.content);
  }
  if (left.kind === "symlink" && right.kind === "symlink") return left.target === right.target;
  return left.kind === right.kind;
}

/**
 * Makes a path hold `entry`; a path that already does is not touched. The location is absolute,
 * because on Windows Bun fails to create the directory `.`, even recursively.
 */
function writeEntry(directory: string, path: string, entry: Entry): void {
  const current = readEntry(directory, path);
  if (isSameEntry(current, entry)) return;
  const location = nodePath.resolve(directory, path);
  if (current.kind !== entry.kind) rmSync(location, { force: true });
  if (entry.kind === "missing") return;
  mkdirSync(nodePath.dirname(location), { recursive: true });
  if (entry.kind === "symlink") {
    rmSync(location, { force: true });
    symlinkSync(entry.target, location);
    return;
  }
  writeFileSync(location, entry.content);
  chmodSync(location, entry.mode);
}

interface GitOptions {
  readonly input?: string | Buffer;
  readonly environment?: Readonly<Record<string, string>>;
}

type Git = (gitArguments: readonly string[], options?: GitOptions) => Buffer;

function gitIn(directory: string): Git {
  return (gitArguments, { input = "", environment = {} } = {}) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...gitArguments], {
      cwd: directory,
      env: { ...process.env, ...environment },
      stdin: typeof input === "string" ? Buffer.from(input) : input,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (exitCode !== 0) {
      throw new Error(`git ${gitArguments[0] ?? ""} failed: ${stderr.toString().trim()}`);
    }
    return stdout;
  };
}

/**
 * Maps each staged regular file to its mode; links, submodules and deletions have no text to fix.
 */
function stagedModes(git: Git): Map<string, string> {
  const fields = git(["diff", "--cached", "--raw", "--no-renames", "--no-relative", "-z"])
    .toString()
    .split("\0");
  const modes = new Map<string, string>();
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const mode = fields[index]?.split(" ", 2)[1];
    const path = fields[index + 1];
    if (path !== undefined && mode?.startsWith("100") === true) modes.set(path, mode);
  }
  return modes;
}

function unstagedPaths(git: Git): string[] {
  return git(["diff", "--name-only", "--no-renames", "--no-relative", "-z"]).toString().split("\0");
}

/**
 * lefthook hides unstaged hunks itself unless told not to, and puts them back by line number.
 */
function assertLefthookHidNothing(directory: string, git: Git): void {
  const patch = git(["rev-parse", "--git-path", "info/lefthook-unstaged.patch"]).toString().trim();
  if (!existsSync(nodePath.resolve(directory, patch))) return;
  throw new Error(
    `lefthook set unstaged changes aside in ${patch}. Commit again, or run lefthook with --no-stage-fixed. If no lefthook is running, the file is left from an interrupted run: apply or delete it first`,
  );
}

/**
 * Makes a new directory for the backup under the git directory, where no commit can pick it up.
 */
function createBackup(git: Git): string {
  const gitDirectory = git(["rev-parse", "--absolute-git-dir"])
    .toString()
    .replace(/\r?\n$/u, "");
  return mkdtempSync(nodePath.join(gitDirectory, "aokit-pre-commit-"));
}

const commandLengthLimit = 20_000;

/**
 * Groups the paths so that no command line exceeds what every platform accepts.
 */
function batches(paths: readonly string[]): string[][] {
  const groups: string[][] = [];
  let length = Infinity;
  for (const path of paths) {
    length += path.length + 3;
    if (length > commandLengthLimit) {
      groups.push([]);
      length = path.length + 3;
    }
    groups.at(-1)?.push(`./${path}`);
  }
  return groups;
}

function assertNotInterrupted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("interrupted, so the working tree was restored");
}

/**
 * Runs a package script in its own process group, so an interrupt also stops what it started.
 */
async function runScript(
  directory: string,
  command: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  assertNotInterrupted(signal);
  const child = Bun.spawn(["bun", "run", ...command], {
    cwd: directory,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
    detached: true,
  });
  const stop = (): void => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  };
  signal.addEventListener("abort", stop);
  const exitCode = await child.exited;
  signal.removeEventListener("abort", stop);
  assertNotInterrupted(signal);
  if (exitCode !== 0) throw new Error(`\`bun run ${command[0] ?? ""}\` failed on the staged files`);
}

/**
 * The linter goes first, because its fixes are not formatted.
 */
const fixCommands = [
  ["lint:fix", "--deny-warnings", "--no-error-on-unmatched-pattern"],
  ["format:write", "--no-error-on-unmatched-pattern"],
] as const;

/**
 * One fixed file: the content to stage, and what the working tree gets.
 */
interface Fix {
  readonly path: string;
  readonly staged: FileEntry;
  readonly working: Entry;
}

/**
 * Reapplies the unstaged changes of a file on top of its fixed staged content.
 */
function reapply(
  git: Git,
  backup: string,
  path: string,
  versions: { readonly fixed: FileEntry; readonly base: FileEntry; readonly working: FileEntry },
): FileEntry {
  const { fixed, base, working } = versions;
  const files = Object.entries({ fixed, base, working }).map(([name, { content }]) => {
    const location = nodePath.join(backup, name);
    writeFileSync(location, content);
    return location;
  });
  try {
    return { ...working, content: git(["merge-file", "--stdout", "--quiet", ...files]) };
  } catch (error) {
    throw new Error(
      `the unstaged changes of "${path}" overlap the fixes to its staged content; stage or stash them and commit again`,
      { cause: error },
    );
  }
}

/**
 * Points the index at the fixed contents. This is the last step, so a failure needs no undo here.
 */
function stageFixes(git: Git, fixes: readonly Fix[], modes: ReadonlyMap<string, string>): void {
  const input = fixes
    .map(({ path, staged }) => {
      const hash = git(["hash-object", "-w", "--path", path, "--stdin"], {
        input: staged.content,
      });
      return `${modes.get(path) ?? "100644"} ${hash.toString().trim()} 0\t${path}\0`;
    })
    .join("");
  const update = (environment?: Readonly<Record<string, string>>): void => {
    git(["update-index", "-z", "--index-info"], {
      input,
      ...(environment === undefined ? {} : { environment }),
    });
  };
  const index = process.env.GIT_INDEX_FILE;
  if (index !== undefined && nodePath.basename(index).startsWith("next-index-")) {
    update({ GIT_INDEX_FILE: nodePath.join(nodePath.dirname(index), "index.lock") });
  }
  update();
}

/**
 * Fixes the staged files whose working tree copies are in `original`, and stages the result.
 */
async function applyFixes(
  context: {
    readonly directory: string;
    readonly git: Git;
    readonly backup: string;
    readonly signal: AbortSignal;
  },
  modes: ReadonlyMap<string, string>,
  original: ReadonlyMap<string, Entry>,
): Promise<void> {
  const { directory, git, backup, signal } = context;
  const paths = [...modes].map(([path]) => path);
  const { partial } = planStagedFix(paths, unstagedPaths(git));
  if (partial.length > 0) {
    git(["checkout-index", "--force", "-z", "--stdin"], { input: partial.join("\0") });
  }
  const before = new Map(paths.map((path) => [path, readFile(directory, path)]));
  for (const command of fixCommands) {
    for (const batch of batches(paths)) {
      // oxlint-disable-next-line no-await-in-loop -- the scripts write the same files, so they run in turn
      await runScript(directory, [...command, ...batch], signal);
    }
  }
  const fixes: Fix[] = [];
  for (const [path, base] of before) {
    const fixed = readFile(directory, path);
    const working = original.get(path) ?? base;
    if (fixed.content.equals(base.content)) writeEntry(directory, path, working);
    else if (!partial.includes(path) || working.kind !== "file") {
      fixes.push({ path, staged: fixed, working: partial.includes(path) ? working : fixed });
    } else {
      fixes.push({
        path,
        staged: fixed,
        working: reapply(git, backup, path, { fixed, base, working }),
      });
    }
  }
  if (fixes.length === 0) return;
  for (const { path, working } of fixes) writeEntry(directory, path, working);
  stageFixes(git, fixes, modes);
}

/**
 * Puts back every file. The backup outlives a failure, because it may hold the only copy.
 */
function restore(directory: string, backup: string, original: ReadonlyMap<string, Entry>): void {
  const failures: string[] = [];
  for (const [path, entry] of original) {
    try {
      writeEntry(directory, path, entry);
    } catch (error) {
      failures.push(`${path} (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `could not restore ${failures.join(", ")}; your files are kept in ${nodePath.join(backup, "files")}`,
    );
  }
}

async function fixStaged(directory: string, signal: AbortSignal): Promise<void> {
  const git = gitIn(directory);
  const modes = stagedModes(git);
  if (modes.size === 0) return;
  assertLefthookHidNothing(directory, git);
  const original = new Map([...modes].map(([path]) => [path, readEntry(directory, path)]));
  const backup = createBackup(git);
  try {
    for (const [path, entry] of original) writeEntry(nodePath.join(backup, "files"), path, entry);
    await applyFixes({ directory, git, backup, signal }, modes, original);
  } catch (error) {
    restore(directory, backup, original);
    rmSync(backup, { recursive: true, force: true });
    throw error;
  }
  rmSync(backup, { recursive: true, force: true });
}

/**
 * Where {@link preCommit} works, what interrupts it and where it reports a refusal.
 */
export interface PreCommitOptions {
  readonly directory?: string;
  readonly signal?: AbortSignal;
  readonly writeError?: (message: string) => void;
}

/**
 * Lints and formats the staged content, stages the fixes and leaves unstaged changes out of the
 * commit; returns the hook exit code. When it refuses, the working tree and the index are as before.
 */
export async function preCommit({
  directory = ".",
  signal = new AbortController().signal,
  writeError = (message) => {
    process.stderr.write(message);
  },
}: PreCommitOptions): Promise<number> {
  try {
    await fixStaged(directory, signal);
    return 0;
  } catch (error) {
    writeError(`pre-commit: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

const workerFlag = "--worker";
const interrupts = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Calls `interrupt` on each signal that would otherwise end the process half way, until undone.
 */
function onInterrupt(interrupt: () => void): () => void {
  for (const name of interrupts) process.on(name, interrupt);
  return () => {
    for (const name of interrupts) process.off(name, interrupt);
  };
}

/**
 * Runs the fix in a separate session. lefthook kills its jobs with SIGKILL on Ctrl-C, which no
 * process can handle; the worker survives it, sees its standard input close and restores the files.
 */
export async function supervise(directory = "."): Promise<number> {
  const worker = Bun.spawn(["bun", import.meta.path, workerFlag], {
    cwd: directory,
    stdin: "pipe",
    stdout: "inherit",
    stderr: "inherit",
    detached: true,
  });
  const undo = onInterrupt(() => {
    void worker.stdin.end();
  });
  const exitCode = await worker.exited;
  undo();
  return exitCode;
}

/**
 * The supervised side: the end of `supervisor`, which outlasts the fix otherwise, interrupts it.
 */
export async function work(
  supervisor: NodeJS.ReadableStream = process.stdin,
  options: Omit<PreCommitOptions, "signal"> = {},
): Promise<number> {
  const controller = new AbortController();
  const interrupt = (): void => {
    controller.abort();
  };
  const undo = onInterrupt(interrupt);
  supervisor.on("end", interrupt);
  supervisor.resume();
  const exitCode = await preCommit({ ...options, signal: controller.signal });
  undo();
  supervisor.pause();
  return exitCode;
}

const isWorker = process.argv[2] === workerFlag;
if (import.meta.main) process.exitCode = isWorker ? await work() : await supervise();
