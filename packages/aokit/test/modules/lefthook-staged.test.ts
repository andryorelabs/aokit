import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";

import { z } from "zod";

import {
  planStagedFix,
  preCommit,
  supervise,
  work,
} from "../../../../registry-src/lefthook/files/scripts/pre-commit.ts";
import {
  refuseEnvKeys,
  stagedKeyFiles,
} from "../../../../registry-src/lefthook/files/scripts/refuse-env-keys.ts";

const scripts = join(import.meta.dir, "../../../../registry-src/lefthook/files/scripts");
const scratch: string[] = [];
const logEntry = z.object({ name: z.string(), files: z.array(z.string()) });

/** Git configuration that ignores the machine's own, and no variable of a surrounding hook. */
const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

/**
 * Stands in for the linter and the formatter. It logs its arguments, fails on `LINT_ERROR`, turns
 * `bad` into `good` in text files, and can hang or replace a file by a directory on request.
 */
const fixer = `
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const [name, ...args] = process.argv.slice(2);
const files = args.filter((argument) => !argument.startsWith("--"));
appendFileSync(".git/fixer.log", JSON.stringify({ name, files }) + "\\n");
let failed = false;
for (const file of files) {
  const content = readFileSync(file);
  if (content.includes(0)) continue;
  const text = content.toString();
  if (name === "lint" && text.includes("LINT_ERROR")) failed = true;
  if (text.includes("bad")) writeFileSync(file, text.replaceAll("bad", "good"));
  if (text.includes("BLOCK_RESTORE")) {
    rmSync(file);
    mkdirSync(file);
    failed = true;
  }
}
if (existsSync(".git/hang")) {
  writeFileSync(".git/hanging", String(process.pid));
  await Bun.sleep(60_000);
}
process.exit(failed ? 1 : 0);
`;

const lines = (...changes: [number, string][]): string => {
  const all = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`);
  for (const [line, text] of changes) all[line - 1] = text;
  return `${all.join("\n")}\n`;
};

const text = (first: string, last: string): string => `${first}\n2\n3\n4\n5\n${last}`;

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function repository() {
  const directory = mkdtempSync(join(tmpdir(), "aokit-staged-"));
  scratch.push(directory);
  const errors: string[] = [];
  const path = (file: string) => join(directory, file);
  const git = (...args: string[]): string => {
    const result = Bun.spawnSync(["git", ...args], { cwd: directory, env: gitEnvironment });
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout.toString();
  };
  const write = (file: string, content: string | Uint8Array): void => {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), content);
  };
  const log = (): { name: string; files: string[] }[] =>
    existsSync(path(".git/fixer.log"))
      ? readFileSync(path(".git/fixer.log"), "utf8")
          .trim()
          .split("\n")
          .map((line) => logEntry.parse(JSON.parse(line)))
      : [];
  git("init", "--quiet", "--initial-branch=main");
  write(".git/fixer.ts", fixer);
  write(
    "package.json",
    JSON.stringify({
      scripts: { "lint:fix": "bun .git/fixer.ts lint", "format:write": "bun .git/fixer.ts format" },
    }),
  );
  git("add", "package.json");
  git("commit", "--quiet", "--message", "chore: start");
  return {
    path,
    git,
    write,
    log,
    errors,
    directory,
    read: (file: string) => readFileSync(path(file), "utf8"),
    staged: (file: string) => git("show", `:${file}`),
    commit: (file: string, content: string | Uint8Array) => {
      write(file, content);
      git("add", "--", file);
      git("commit", "--quiet", "--message", `chore: add ${file}`);
    },
    run: (signal?: AbortSignal) =>
      preCommit({
        directory,
        writeError: (message) => errors.push(message),
        ...(signal === undefined ? {} : { signal }),
      }),
    backups: () => readdirSync(path(".git")).filter((name) => name.startsWith("aokit-pre-commit-")),
  };
}

/** A tracked file with a staged change on line 1 and an unstaged one on line 12. */
function partlyStaged(file = "a.txt", staged = "bad staged") {
  const project = repository();
  project.commit(file, lines());
  project.write(file, lines([1, staged]));
  project.git("add", "--", file);
  const working = lines([1, staged], [12, "bad unstaged"]);
  project.write(file, working);
  return { ...project, working };
}

test("planStagedFix separates the files that also have unstaged changes", () => {
  expect(planStagedFix(["a", "b", "c"], ["b", "d"])).toEqual({ full: ["a", "c"], partial: ["b"] });
});

describe("staged content", () => {
  test("only the staged hunks are fixed, and the unstaged ones remain", async () => {
    const { run, staged, read, backups } = partlyStaged();
    expect(await run()).toBe(0);
    expect(staged("a.txt")).toBe(lines([1, "good staged"]));
    expect(read("a.txt")).toBe(lines([1, "good staged"], [12, "bad unstaged"]));
    expect(backups()).toEqual([]);
  });

  test("only staged files reach both scripts", async () => {
    const { run, write, git, commit, log, read } = repository();
    commit("unstaged.txt", "one\n");
    write("unstaged.txt", "bad\n");
    write("untracked.txt", "bad\n");
    write("dir/with space.txt", "bad\n");
    write("-dash.txt", "bad\n");
    git("add", "--", "dir/with space.txt", "-dash.txt");
    expect(await run()).toBe(0);
    const files = ["./-dash.txt", "./dir/with space.txt"];
    expect(log()).toEqual([
      { name: "lint", files },
      { name: "format", files },
    ]);
    expect(git("show", ":dir/with space.txt")).toBe("good\n");
    expect(read("unstaged.txt")).toBe("bad\n");
    expect(read("untracked.txt")).toBe("bad\n");
    expect(git("status", "--porcelain")).toContain("?? untracked.txt");
  });

  test("many files are passed in several runs, each file once", async () => {
    const { run, write, git, log } = repository();
    const names = Array.from({ length: 300 }, (_, index) => `${"n".repeat(100)}-${index}.txt`);
    for (const name of names) write(name, "fine\n");
    git("add", "--all");
    expect(await run()).toBe(0);
    const lint = log().filter(({ name }) => name === "lint");
    expect(lint.length).toBeGreaterThan(1);
    expect(lint.flatMap(({ files }) => files).toSorted()).toEqual(
      names.map((name) => `./${name}`).toSorted(),
    );
  });

  test("a commit with nothing to fix runs nothing", async () => {
    const { run, log } = repository();
    expect(await run()).toBe(0);
    expect(log()).toEqual([]);
  });

  test("a renamed file is fixed under its new name", async () => {
    const { run, git, write, commit, staged, read } = repository();
    commit("old.txt", lines());
    git("mv", "old.txt", "new.txt");
    write("new.txt", lines([1, "bad staged"]));
    git("add", "new.txt");
    write("new.txt", lines([1, "bad staged"], [12, "bad unstaged"]));
    expect(await run()).toBe(0);
    expect(staged("new.txt")).toBe(lines([1, "good staged"]));
    expect(read("new.txt")).toBe(lines([1, "good staged"], [12, "bad unstaged"]));
    expect(git("ls-files", "old.txt")).toBe("");
  });

  test("a deleted file is skipped", async () => {
    const { run, git, commit, log } = repository();
    commit("gone.txt", "bad\n");
    git("rm", "--quiet", "gone.txt");
    expect(await run()).toBe(0);
    expect(log()).toEqual([]);
    expect(git("status", "--porcelain")).toBe("D  gone.txt\n");
  });

  test("a file staged and then deleted stays deleted in the working tree", async () => {
    const { run, git, write, staged, path } = repository();
    write("dir/a.txt", "bad\n");
    git("add", "dir/a.txt");
    rmSync(path("dir"), { recursive: true });
    expect(await run()).toBe(0);
    expect(staged("dir/a.txt")).toBe("good\n");
    expect(existsSync(path("dir/a.txt"))).toBe(false);
  });

  test("a file staged and then replaced by a symbolic link keeps the link", async () => {
    const { run, git, write, staged, path } = repository();
    write("a.txt", "bad\n");
    git("add", "a.txt");
    rmSync(path("a.txt"));
    symlinkSync("package.json", path("a.txt"));
    expect(await run()).toBe(0);
    expect(staged("a.txt")).toBe("good\n");
    expect(readlinkSync(path("a.txt"))).toBe("package.json");
  });

  test("a staged symbolic link is not followed", async () => {
    const { run, git, write, path, log, read } = repository();
    write("target.txt", "bad\n");
    symlinkSync("target.txt", path("link.txt"));
    git("add", "link.txt");
    expect(await run()).toBe(0);
    expect(log()).toEqual([]);
    expect(read("target.txt")).toBe("bad\n");
  });

  test("a partly staged binary file keeps both versions byte for byte", async () => {
    const { run, git, write, commit, path } = repository();
    commit("a.bin", Uint8Array.of(0, 1, 2));
    write("a.bin", Uint8Array.of(0, 255, 2, 3));
    git("add", "a.bin");
    write("a.bin", Uint8Array.of(0, 254, 9));
    const before = git("rev-parse", ":a.bin");
    expect(await run()).toBe(0);
    expect(git("rev-parse", ":a.bin")).toBe(before);
    expect([...readFileSync(path("a.bin"))]).toEqual([0, 254, 9]);
  });

  test("a partly staged file without a final newline gets none", async () => {
    const { run, git, write, staged, read } = repository();
    write("a.txt", text("bad", "last"));
    git("add", "a.txt");
    write("a.txt", text("bad", "unstaged"));
    expect(await run()).toBe(0);
    expect(staged("a.txt")).toBe(text("good", "last"));
    expect(read("a.txt")).toBe(text("good", "unstaged"));
  });

  test.skipIf(process.platform === "win32")("file modes survive on both sides", async () => {
    const { run, git, path } = partlyStaged();
    chmodSync(path("a.txt"), 0o755);
    expect(await run()).toBe(0);
    expect(git("ls-files", "--stage", "a.txt")).toStartWith("100644 ");
    expect(lstatSync(path("a.txt")).mode & 0o777).toBe(0o755);
  });
});

describe("a refused commit", () => {
  test("a lint error blocks it and restores the working tree and the index", async () => {
    const { run, staged, read, working, backups, log } = partlyStaged("a.txt", "bad LINT_ERROR");
    expect(await run()).toBe(1);
    expect(staged("a.txt")).toBe(lines([1, "bad LINT_ERROR"]));
    expect(read("a.txt")).toBe(working);
    expect(backups()).toEqual([]);
    expect(log().map(({ name }) => name)).toEqual(["lint"]);
  });

  test("a fix that overlaps an unstaged change restores both", async () => {
    const { run, write, staged, read, errors, backups } = partlyStaged();
    const working = lines([1, "bad staged and edited"]);
    write("a.txt", working);
    expect(await run()).toBe(1);
    expect(staged("a.txt")).toBe(lines([1, "bad staged"]));
    expect(read("a.txt")).toBe(working);
    expect(errors.join("")).toContain("a.txt");
    expect(errors.join("")).toContain("overlap");
    expect(backups()).toEqual([]);
  });

  test("a failed restore keeps the backup and prints its path", async () => {
    const { run, errors, backups, path, working } = partlyStaged("a.txt", "BLOCK_RESTORE");
    expect(await run()).toBe(1);
    const [backup = "none"] = backups();
    expect(errors.join("")).toContain(join(".git", backup));
    expect(readFileSync(path(join(".git", backup, "files/a.txt")), "utf8")).toBe(working);
  });

  test("a directory in the place of a staged file is left alone", async () => {
    const { run, git, write, path, read, errors, log } = repository();
    write("a.txt", "bad\n");
    git("add", "a.txt");
    rmSync(path("a.txt"));
    write("a.txt/precious.txt", "mine\n");
    expect(await run()).toBe(1);
    expect(read("a.txt/precious.txt")).toBe("mine\n");
    expect(errors.join("")).toContain("a.txt");
    expect(log()).toEqual([]);
  });

  test("hunks that lefthook hid itself are refused", async () => {
    const { run, git, write, errors, staged } = repository();
    write("a.txt", "bad\n");
    git("add", "a.txt");
    write(".git/info/lefthook-unstaged.patch", "patch");
    expect(await run()).toBe(1);
    expect(errors.join("")).toContain("--no-stage-fixed");
    expect(staged("a.txt")).toBe("bad\n");
  });

  test("an interrupt before the scripts start restores the working tree", async () => {
    const { run, read, working, log } = partlyStaged();
    expect(await run(AbortSignal.abort())).toBe(1);
    expect(read("a.txt")).toBe(working);
    expect(log()).toEqual([]);
  });

  test("an interrupt while a script runs stops it and restores the working tree", async () => {
    const { run, read, working, write, path, staged } = partlyStaged();
    write(".git/hang", "");
    const controller = new AbortController();
    const finished = run(controller.signal);
    await waitFor(() => existsSync(path(".git/hanging")));
    controller.abort();
    expect(await finished).toBe(1);
    expect(read("a.txt")).toBe(working);
    expect(staged("a.txt")).toBe(lines([1, "bad staged"]));
  });
});

describe("the supervised fix", () => {
  test("gives the exit code of its worker", async () => {
    const { directory, staged } = partlyStaged();
    expect(await supervise(directory)).toBe(0);
    expect(staged("a.txt")).toBe(lines([1, "good staged"]));
  });

  test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
    "%s reaches the worker, which restores the working tree",
    async (signal) => {
      const { directory, write, path, read, working } = partlyStaged();
      write(".git/hang", "");
      const listeners = process.listenerCount(signal);
      const finished = supervise(directory);
      await waitFor(() => existsSync(path(".git/hanging")));
      process.emit(signal);
      expect(await finished).toBe(1);
      expect(read("a.txt")).toBe(working);
      expect(process.listenerCount(signal)).toBe(listeners);
    },
  );

  test("the worker restores the working tree when its supervisor is gone", async () => {
    const { directory, write, path, read, working, errors } = partlyStaged();
    write(".git/hang", "");
    const supervisor = new PassThrough();
    const finished = work(supervisor, {
      directory,
      writeError: (message) => errors.push(message),
    });
    await waitFor(() => existsSync(path(".git/hanging")));
    supervisor.end();
    expect(await finished).toBe(1);
    expect(read("a.txt")).toBe(working);
    expect(errors.join("")).toContain("interrupted");
  });

  test("an interrupt stops the script where process groups do not exist", async () => {
    const { run, write, path, read, working } = partlyStaged();
    write(".git/hang", "");
    const controller = new AbortController();
    const finished = run(controller.signal);
    await waitFor(() => existsSync(path(".git/hanging")));
    const kill = spyOn(process, "kill").mockImplementationOnce(() => {
      throw new Error("ESRCH");
    });
    try {
      controller.abort();
      expect(await finished).toBe(1);
    } finally {
      kill.mockRestore();
    }
    expect(read("a.txt")).toBe(working);
  });

  test("refusals go to standard error by default", async () => {
    const project = partlyStaged("a.txt", "LINT_ERROR");
    project.write(".env.keys", "x\n");
    project.git("add", ".env.keys");
    const standardError = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(await preCommit({ directory: project.directory })).toBe(1);
      expect(refuseEnvKeys(project.directory)).toBe(1);
      expect(standardError).toHaveBeenCalledWith(expect.stringContaining("lint:fix"));
      expect(standardError).toHaveBeenCalledWith(expect.stringContaining(".env.keys"));
    } finally {
      standardError.mockRestore();
    }
  });

  test("a commit of named paths also updates the index git keeps afterwards", async () => {
    const { run, git, write, path } = repository();
    write("a.txt", "bad\n");
    git("add", "a.txt");
    for (const name of ["next-index-1.lock", "index.lock"]) {
      writeFileSync(path(`.git/${name}`), readFileSync(path(".git/index")));
    }
    process.env.GIT_INDEX_FILE = path(".git/next-index-1.lock");
    try {
      expect(await run()).toBe(0);
    } finally {
      delete process.env.GIT_INDEX_FILE;
    }
    writeFileSync(path(".git/index"), readFileSync(path(".git/index.lock")));
    rmSync(path(".git/index.lock"));
    expect(git("show", ":a.txt")).toBe("good\n");
  });

  test("a file in the place of a parent directory is left alone", async () => {
    const { run, git, write, path, read, errors } = repository();
    write("dir/a.txt", "bad\n");
    git("add", "dir/a.txt");
    rmSync(path("dir"), { recursive: true });
    write("dir", "mine\n");
    expect(await run()).toBe(1);
    expect(read("dir")).toBe("mine\n");
    expect(errors.join("")).toContain('"dir" stands in the place');
  });
});

async function waitFor(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out");
    // oxlint-disable-next-line no-await-in-loop -- polling waits between checks
    await Bun.sleep(10);
  }
}

/** Installs the script as the pre-commit hook of the repository. */
function installHook(path: (file: string) => string): void {
  writeFileSync(
    path(".git/hooks/pre-commit"),
    `#!/bin/sh\nexec bun "${join(scripts, "pre-commit.ts")}"\n`,
  );
  chmodSync(path(".git/hooks/pre-commit"), 0o755);
}

describe.skipIf(process.platform === "win32")("a real commit", () => {
  test("holds only the fixed staged hunks", () => {
    const { path, git, read } = partlyStaged();
    installHook(path);
    git("commit", "--quiet", "--message", "feat: change");
    expect(git("show", "HEAD:a.txt")).toBe(lines([1, "good staged"]));
    expect(read("a.txt")).toBe(lines([1, "good staged"], [12, "bad unstaged"]));
    expect(git("status", "--porcelain")).toBe(" M a.txt\n");
  });

  test("works as the first commit of a repository", () => {
    const { path, git, write, read } = repository();
    git("update-ref", "-d", "HEAD");
    write("a.txt", lines([1, "bad"]));
    git("add", "a.txt");
    write("a.txt", lines([1, "bad"], [12, "unstaged"]));
    installHook(path);
    git("commit", "--quiet", "--message", "feat: first");
    expect(git("show", "HEAD:a.txt")).toBe(lines([1, "good"]));
    expect(read("a.txt")).toBe(lines([1, "good"], [12, "unstaged"]));
  });

  test.each([["--all"], ["a.txt"]])("leaves a clean index with `git commit %s`", (argument) => {
    const { path, git, write, commit } = repository();
    commit("a.txt", "one\n");
    installHook(path);
    write("a.txt", "bad\n");
    git("commit", "--quiet", "--message", "feat: change", argument);
    expect(git("show", "HEAD:a.txt")).toBe("good\n");
    expect(git("status", "--porcelain")).toBe("");
  });

  test.each(["SIGINT", "SIGTERM", "SIGHUP", "SIGKILL"] as const)(
    "%s between the backup and the reapply restores the working tree",
    async (signal) => {
      const { directory, path, write, read, working, staged, backups } = partlyStaged();
      write(".git/hang", "");
      const hook = Bun.spawn([process.execPath, join(scripts, "pre-commit.ts")], {
        cwd: directory,
        env: gitEnvironment,
        stdout: "ignore",
        stderr: "ignore",
      });
      await waitFor(() => existsSync(path(".git/hanging")));
      expect(read("a.txt")).not.toBe(working);
      hook.kill(signal);
      expect(await hook.exited).not.toBe(0);
      await waitFor(() => backups().length === 0);
      expect(read("a.txt")).toBe(working);
      expect(staged("a.txt")).toBe(lines([1, "bad staged"]));
    },
    20_000,
  );
});

describe("the .env.keys guard", () => {
  test("names key files in any directory and nothing else", () => {
    const paths = [".env.keys", "apps/web/.env.keys", ".env", ".env.keys.md", "env.keys"];
    expect(stagedKeyFiles(paths)).toEqual([".env.keys", "apps/web/.env.keys"]);
  });

  test("refuses a staged key file and accepts its removal", () => {
    const { directory, git, write, commit } = repository();
    const errors: string[] = [];
    const run = () => refuseEnvKeys(directory, (message) => errors.push(message));
    expect(run()).toBe(0);
    write(".env.keys", "DOTENV_PRIVATE_KEY=x\n");
    git("add", "--force", ".env.keys");
    expect(run()).toBe(1);
    expect(errors.join("")).toContain(".env.keys");
    expect(errors.join("")).not.toContain("DOTENV_PRIVATE_KEY");
    git("rm", "--quiet", "--cached", ".env.keys");
    expect(run()).toBe(0);
    commit(".env.keys", "x\n");
    git("rm", "--quiet", "--cached", ".env.keys");
    expect(run()).toBe(0);
  });

  test("fails outside a repository instead of letting the commit through", () => {
    const directory = mkdtempSync(join(tmpdir(), "aokit-staged-"));
    scratch.push(directory);
    const errors: string[] = [];
    expect(refuseEnvKeys(directory, (message) => errors.push(message))).toBe(1);
    expect(errors).toHaveLength(1);
  });
});
