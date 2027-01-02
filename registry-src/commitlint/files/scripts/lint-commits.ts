/**
 * Runs git with the given arguments.
 */
export type GitRunner = (gitArguments: readonly string[]) => {
  readonly exitCode: number;
  readonly stdout: string;
};

/**
 * The commits to lint are `from..HEAD`; `empty` when there are none.
 */
export type CommitRange =
  | { readonly ok: true; readonly from: string; readonly empty: boolean }
  | { readonly ok: false; readonly message: string };

/**
 * Starts the range at the merge base of `HEAD` with `origin/<trunk>`, or with the local trunk
 * when the remote one is missing.
 */
export function commitRange(git: GitRunner, trunk: string): CommitRange {
  const commitSuffix = "^{commit}";
  const base = [`refs/remotes/origin/${trunk}`, `refs/heads/${trunk}`].find(
    (reference) =>
      git(["rev-parse", "--verify", "--quiet", `${reference}${commitSuffix}`]).exitCode === 0,
  );
  if (base === undefined) {
    return {
      ok: false,
      message: `lint:commits: no origin/${trunk} or local ${trunk} branch; run \`git fetch origin ${trunk}\` and retry`,
    };
  }
  const mergeBase = git(["merge-base", base, "HEAD"]);
  const from = mergeBase.stdout.trim();
  if (from === "" || mergeBase.exitCode !== 0) {
    return {
      ok: false,
      message: `lint:commits: no merge base with ${trunk}; in a shallow clone, run \`git fetch --unshallow\` and retry`,
    };
  }
  return { ok: true, from, empty: git(["rev-parse", "HEAD"]).stdout.trim() === from };
}

/**
 * Collaborators of {@link lintCommits}.
 */
export interface LintCommitsDependencies {
  readonly git: GitRunner;
  readonly runCommitlint: (commitlintArguments: readonly string[]) => number;
  readonly writeError: (message: string) => void;
}

/**
 * Lints every commit since the merge base with `trunk` and returns the exit code.
 */
export function lintCommits(
  trunk: string | undefined,
  { git, runCommitlint, writeError }: LintCommitsDependencies,
): number {
  if (trunk === undefined) {
    writeError("usage: bun scripts/lint-commits.ts <trunk>\n");
    return 1;
  }
  const range = commitRange(git, trunk);
  if (!range.ok) {
    writeError(`${range.message}\n`);
    return 1;
  }
  return range.empty
    ? 0
    : runCommitlint(["commitlint", "--from", range.from, "--to", "HEAD", "--verbose"]);
}

/**
 * A process ended by a signal has no exit code; that is a failure.
 */
function exitStatus(code: number | null): number {
  return code ?? 1;
}

/**
 * The real git and commitlint of the Project in `directory`.
 */
export function processDependencies(directory = "."): LintCommitsDependencies {
  return {
    git: (gitArguments) => {
      const result = Bun.spawnSync(["git", ...gitArguments], {
        cwd: directory,
        stdout: "pipe",
        stderr: "pipe",
      });
      return { exitCode: exitStatus(result.exitCode), stdout: result.stdout.toString() };
    },
    runCommitlint: (commitlintArguments) =>
      exitStatus(
        Bun.spawnSync(["bun", "x", "--no-install", ...commitlintArguments], {
          cwd: directory,
          stdout: "inherit",
          stderr: "inherit",
        }).exitCode,
      ),
    writeError: (message) => {
      process.stderr.write(message);
    },
  };
}

if (import.meta.main) process.exitCode = lintCommits(process.argv[2], processDependencies());
