/**
 * What decides whether the Git hooks can be installed.
 */
export interface PrepareState {
  /**
   * False outside git, and in a directory below the root of a repository.
   */
  readonly atRepositoryRoot: boolean;
  /**
   * The value of `core.hooksPath`, or `undefined` when it is not set.
   */
  readonly hooksPath: string | undefined;
}

/**
 * What `prepare` does with the Git hooks.
 */
export type PreparePlan = "skip" | "install" | "unset-and-install";

/**
 * The hooks path Husky sets, which would hide the hooks lefthook installs.
 */
const huskyHooksPath = ".husky/_";

/**
 * Only the path Husky left is replaced; any other hooks path belongs to the user.
 */
export function planPrepare({ atRepositoryRoot, hooksPath }: PrepareState): PreparePlan {
  if (!atRepositoryRoot) return "skip";
  if (hooksPath === undefined) return "install";
  return hooksPath === huskyHooksPath ? "unset-and-install" : "skip";
}

/**
 * Collaborators of {@link prepare}.
 */
export interface PrepareDependencies {
  readonly readState: () => PrepareState;
  /**
   * Returns whether the repository's own `core.hooksPath` was removed.
   */
  readonly unsetHooksPath: () => boolean;
  /**
   * Returns whether lefthook installed the hooks.
   */
  readonly installHooks: () => boolean;
  readonly warn: (message: string) => void;
}

/**
 * Installs the Git hooks when that is safe. A problem is a warning, so an install never fails.
 */
export function prepare({
  readState,
  unsetHooksPath,
  installHooks,
  warn,
}: PrepareDependencies): void {
  const state = readState();
  const plan = planPrepare(state);
  if (plan === "skip") {
    if (state.atRepositoryRoot) {
      warn(
        `prepare: core.hooksPath is "${state.hooksPath ?? ""}", so the lefthook hooks were not installed; unset it and run \`bun run prepare\` to use them\n`,
      );
    }
    return;
  }
  if (plan === "unset-and-install" && !unsetHooksPath()) {
    warn(
      `prepare: could not unset core.hooksPath (${huskyHooksPath}) in this repository; remove it from your git configuration and run \`bun run prepare\`\n`,
    );
    return;
  }
  if (!installHooks()) {
    warn("prepare: lefthook install failed, so the Git hooks are not installed\n");
  }
}

/**
 * The real git and lefthook of the Project in `directory`.
 */
export function processDependencies(directory = ".", gitCommand = "git"): PrepareDependencies {
  const gitPath = Bun.which(gitCommand);
  const git = (...gitArguments: readonly string[]): string | undefined => {
    if (gitPath === null) return undefined;
    const result = Bun.spawnSync([gitPath, ...gitArguments], {
      cwd: directory,
      stdout: "pipe",
      stderr: "ignore",
    });
    return result.exitCode === 0 ? result.stdout.toString().replace(/\r?\n$/u, "") : undefined;
  };
  return {
    readState: () => ({
      atRepositoryRoot: git("rev-parse", "--show-cdup") === "",
      hooksPath: git("config", "--get", "core.hooksPath"),
    }),
    unsetHooksPath: () =>
      git("config", "--local", "--unset-all", "core.hooksPath") !== undefined &&
      git("config", "--get", "core.hooksPath") === undefined,
    installHooks: () =>
      Bun.spawnSync(["bun", "x", "--no-install", "lefthook", "install"], {
        cwd: directory,
        stdout: "inherit",
        stderr: "inherit",
      }).exitCode === 0,
    warn: (message) => {
      process.stderr.write(message);
    },
  };
}

if (import.meta.main) prepare(processDependencies());
