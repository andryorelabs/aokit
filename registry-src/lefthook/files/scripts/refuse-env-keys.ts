/**
 * The staged paths that hold dotenvx private keys.
 */
export function stagedKeyFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => path.split("/").at(-1) === ".env.keys");
}

/**
 * Refuses a commit that adds or changes a `.env.keys` file; returns the hook exit code.
 */
export function refuseEnvKeys(
  directory = ".",
  writeError: (message: string) => void = (message) => {
    process.stderr.write(message);
  },
): number {
  const { exitCode, stdout } = Bun.spawnSync(
    [
      "git",
      "diff",
      "--cached",
      "--name-only",
      "--no-renames",
      "--no-relative",
      "--diff-filter=d",
      "-z",
    ],
    { cwd: directory, stdout: "pipe", stderr: "ignore" },
  );
  if (exitCode !== 0) {
    writeError("pre-commit: could not list the staged files to look for .env.keys\n");
    return 1;
  }
  const keyFiles = stagedKeyFiles(stdout.toString().split("\0"));
  for (const path of keyFiles) {
    writeError(
      `pre-commit: ${path} holds private keys and must not be committed; run \`git rm --cached -- "${path}"\` and add it to .gitignore\n`,
    );
  }
  return keyFiles.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = refuseEnvKeys();
