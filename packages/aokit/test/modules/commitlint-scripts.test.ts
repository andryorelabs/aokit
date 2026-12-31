import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  commitRange,
  type GitRunner,
  lintCommits,
  processDependencies,
} from "../../../../registry-src/commitlint/files/scripts/lint-commits.ts";

const script = join(
  import.meta.dir,
  "../../../../registry-src/commitlint/files/scripts/lint-commits.ts",
);

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(
    [
      "git",
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
    ].concat(args),
    { cwd, stdout: "pipe", stderr: "pipe" },
  );
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

function runnerIn(cwd: string): GitRunner {
  return processDependencies(cwd).git;
}

function head(cwd: string): string {
  return runnerIn(cwd)(["rev-parse", "HEAD"]).stdout.trim();
}

function repository(trunk: string): string {
  const directory = mkdtempSync(join(tmpdir(), "aokit-lint-commits-"));
  git(directory, "init", "--quiet", `--initial-branch=${trunk}`);
  git(directory, "commit", "--quiet", "--allow-empty", "-m", "chore: start");
  return directory;
}

describe("commitRange", () => {
  test("starts at the merge base with the remote trunk, not the local one", () => {
    const directory = repository("develop");
    const base = head(directory);
    git(directory, "update-ref", "refs/remotes/origin/develop", base);
    git(directory, "commit", "--quiet", "--allow-empty", "-m", "feat: local only");
    git(directory, "checkout", "--quiet", "-b", "feat/x");
    git(directory, "commit", "--quiet", "--allow-empty", "-m", "feat: x");
    expect(commitRange(runnerIn(directory), "develop")).toEqual({
      ok: true,
      from: base,
      empty: false,
    });
  });

  test("falls back to the local trunk", () => {
    const directory = repository("main");
    const base = head(directory);
    git(directory, "checkout", "--quiet", "-b", "feat/x");
    git(directory, "commit", "--quiet", "--allow-empty", "-m", "feat: x");
    expect(commitRange(runnerIn(directory), "main")).toEqual({
      ok: true,
      from: base,
      empty: false,
    });
  });

  test("says how to fetch a trunk that exists nowhere", () => {
    const range = commitRange(runnerIn(repository("main")), "develop");
    expect(range.ok).toBe(false);
    if (!range.ok) expect(range.message).toContain("git fetch origin develop");
  });

  test("reports unrelated histories", () => {
    const directory = repository("main");
    git(directory, "checkout", "--quiet", "--orphan", "feat/x");
    git(directory, "commit", "--quiet", "--allow-empty", "-m", "feat: x");
    const range = commitRange(runnerIn(directory), "main");
    expect(range.ok).toBe(false);
    if (!range.ok) expect(range.message).toContain("no merge base");
  });
});

function run(directory: string, trunk: string | undefined, exitCode = 0) {
  const ran: string[] = [];
  const errors: string[] = [];
  const code = lintCommits(trunk, {
    git: runnerIn(directory),
    runCommitlint: (args) => {
      ran.push(args.join(" "));
      return exitCode;
    },
    writeError: (message) => errors.push(message),
  });
  return { code, ran, errors };
}

describe("lintCommits", () => {
  test("lints the range up to HEAD and returns the commitlint exit code", () => {
    const directory = repository("main");
    const base = head(directory);
    git(directory, "checkout", "--quiet", "-b", "feat/x");
    git(directory, "commit", "--quiet", "--allow-empty", "-m", "bad");
    const result = run(directory, "main", 1);
    expect(result.code).toBe(1);
    expect(result.ran).toEqual([`commitlint --from ${base} --to HEAD --verbose`]);
  });

  test("passes a branch with no new commits", () => {
    const result = run(repository("main"), "main", 1);
    expect(result).toEqual({ code: 0, ran: [], errors: [] });
  });

  test("fails without a trunk argument", () => {
    const result = run(repository("main"), undefined);
    expect(result.code).toBe(1);
    expect(result.errors.join("")).toContain("usage");
  });

  test("reports a missing trunk without linting", () => {
    const result = run(repository("main"), "develop");
    expect(result.code).toBe(1);
    expect(result.ran).toEqual([]);
    expect(result.errors.join("")).toContain("git fetch origin develop");
  });

  test("runs as a process", () => {
    const passing = Bun.spawnSync(["bun", script, "main"], { cwd: repository("main") });
    expect(passing.exitCode).toBe(0);
    const missing = Bun.spawnSync(["bun", script, "develop"], {
      cwd: repository("main"),
      stderr: "pipe",
    });
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr.toString()).toContain("git fetch origin develop");
  });
});

describe("processDependencies", () => {
  test("runs the installed commitlint and writes errors to standard error", () => {
    const dependencies = processDependencies();
    expect(dependencies.runCommitlint(["commitlint", "--version"])).toBe(0);
    expect(() => {
      dependencies.writeError("");
    }).not.toThrow();
  });
});
