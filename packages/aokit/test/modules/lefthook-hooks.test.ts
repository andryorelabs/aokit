import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

import {
  planPrepare,
  prepare,
  processDependencies,
} from "../../../../registry-src/lefthook/files/scripts/prepare.ts";
import { buildSelection } from "./support/index.ts";

const prepareScript = join(
  import.meta.dir,
  "../../../../registry-src/lefthook/files/scripts/prepare.ts",
);

const hooksSchema = z.object({
  "pre-push": z.object({
    jobs: z.tuple([z.object({ run: z.string(), use_stdin: z.literal(true) })]),
  }),
});

const scratch: string[] = [];

/** Git configuration that ignores the machine's own, so a global hooks path cannot leak in. */
const gitEnvironment = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "aokit-lefthook-"));
  scratch.push(directory);
  return directory;
}

function git(directory: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd: directory,
    env: gitEnvironment,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function writeExecutable(path: string, content: string): void {
  write(path, content);
  chmodSync(path, 0o755);
}

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/**
 * A repository with a remote whose pre-push hook runs the rendered job the way lefthook does: the
 * `run` line in a shell at the root, with the refs on standard input.
 */
async function repositoryWithHook(): Promise<string> {
  const built = await buildSelection(["lefthook", "oxc"], "single", {
    lefthook: { trunk: "develop" },
  });
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const directory = join(temporaryDirectory(), "project");
  write(join(directory, "scripts/pre-push.ts"), String(vfs.read("scripts/pre-push.ts")));
  write(
    join(directory, "package.json"),
    JSON.stringify({ scripts: { typecheck: "echo typecheck >> ran.txt" } }),
  );
  git(directory, "init", "--quiet", "--initial-branch=develop");
  git(directory, "init", "--quiet", "--bare", "../remote.git");
  git(directory, "remote", "add", "origin", "../remote.git");
  git(directory, "add", "--all");
  git(directory, "commit", "--quiet", "--message", "feat: start");
  git(directory, "push", "--quiet", "origin", "develop", "HEAD:Old_Name");
  const { run } = hooksSchema.parse(parse(String(vfs.read("lefthook.yml"))))["pre-push"].jobs[0];
  writeExecutable(join(directory, ".git/hooks/pre-push"), `#!/bin/sh\n${run}\n`);
  return directory;
}

describe("a real push through the pre-push job", () => {
  test.each([
    ["the trunk", "HEAD:develop", "pre-push: pushing to develop is not allowed"],
    ["main", "HEAD:main", "pre-push: pushing to main is not allowed"],
    ["a badly named branch", "HEAD:Bad_Name", 'pre-push: branch "Bad_Name" must match one of'],
  ])("is refused for %s", async (_name, refspec, message) => {
    const directory = await repositoryWithHook();
    git(directory, "commit", "--quiet", "--allow-empty", "--message", "feat: more");
    const { exitCode, stderr } = git(directory, "push", "origin", refspec);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain(message);
    expect(existsSync(join(directory, "ran.txt"))).toBe(false);
  });

  test("is allowed for a tag and a deletion, and runs no check", async () => {
    const directory = await repositoryWithHook();
    git(directory, "tag", "v1");
    const tag = git(directory, "push", "origin", "v1");
    expect(tag.exitCode, tag.stderr).toBe(0);
    const deletion = git(directory, "push", "origin", ":Old_Name");
    expect(deletion.exitCode, deletion.stderr).toBe(0);
    expect(existsSync(join(directory, "ran.txt"))).toBe(false);
  });

  test("runs the checks for a well named branch", async () => {
    const directory = await repositoryWithHook();
    const { exitCode, stderr } = git(directory, "push", "origin", "HEAD:feat/x");
    expect(exitCode, stderr).toBe(0);
    expect(existsSync(join(directory, "ran.txt"))).toBe(true);
  });
});

describe("planPrepare", () => {
  test.each([
    [{ atRepositoryRoot: false, hooksPath: undefined }, "skip"],
    [{ atRepositoryRoot: false, hooksPath: ".husky/_" }, "skip"],
    [{ atRepositoryRoot: true, hooksPath: undefined }, "install"],
    [{ atRepositoryRoot: true, hooksPath: ".husky/_" }, "unset-and-install"],
    [{ atRepositoryRoot: true, hooksPath: ".githooks" }, "skip"],
    [{ atRepositoryRoot: true, hooksPath: ".husky" }, "skip"],
    [{ atRepositoryRoot: true, hooksPath: "" }, "skip"],
  ] as const)("%o gives %s", (state, plan) => {
    expect(planPrepare(state)).toBe(plan);
  });
});

/**
 * A directory whose installed `lefthook` records its arguments and exits with `exitCode`. Bun
 * installs it, so `node_modules/.bin` gets the shim of the running platform: a link on POSIX, an
 * executable on Windows.
 */
function projectWithLefthook(exitCode = 0): string {
  const directory = temporaryDirectory();
  write(
    join(directory, "package.json"),
    JSON.stringify({ devDependencies: { lefthook: "file:./vendor/lefthook" } }),
  );
  write(
    join(directory, "vendor/lefthook/package.json"),
    JSON.stringify({ name: "lefthook", version: "0.0.0", bin: { lefthook: "cli.js" } }),
  );
  write(
    join(directory, "vendor/lefthook/cli.js"),
    `#!/usr/bin/env bun
require("node:fs").appendFileSync("installed.txt", process.argv.slice(2).join(" ") + "\\n");
process.exit(${exitCode});
`,
  );
  const install = Bun.spawnSync([process.execPath, "install"], { cwd: directory, stderr: "pipe" });
  if (install.exitCode !== 0) throw new Error(install.stderr.toString());
  return directory;
}

function repository(hooksPath?: string, exitCode = 0): string {
  const directory = projectWithLefthook(exitCode);
  git(directory, "init", "--quiet");
  if (hooksPath !== undefined) git(directory, "config", "core.hooksPath", hooksPath);
  return directory;
}

async function runPrepare(directory: string, environment: Record<string, string> = {}) {
  const result = Bun.spawnSync([process.execPath, prepareScript], {
    cwd: directory,
    env: { ...gitEnvironment, ...environment },
    stdout: "pipe",
    stderr: "pipe",
  });
  const log = Bun.file(join(directory, "installed.txt"));
  return {
    exitCode: result.exitCode,
    stderr: result.stderr.toString(),
    installed: (await log.exists()) ? await log.text() : "",
  };
}

function hooksPathOf(directory: string): string {
  return git(directory, "config", "--get", "core.hooksPath").stdout.trim();
}

describe("the prepare script", () => {
  test("does nothing outside git", async () => {
    expect(await runPrepare(projectWithLefthook())).toEqual({
      exitCode: 0,
      stderr: "",
      installed: "",
    });
  });

  test("does nothing below the root of another repository", async () => {
    const directory = repository();
    const nested = join(directory, "nested");
    write(join(nested, "package.json"), "{}");
    expect(await runPrepare(nested)).toEqual({ exitCode: 0, stderr: "", installed: "" });
  });

  test("installs the hooks in a repository", async () => {
    expect(await runPrepare(repository())).toEqual({
      exitCode: 0,
      stderr: "",
      installed: "install\n",
    });
  });

  test("unsets the hooks path Husky left, then installs", async () => {
    const directory = repository(".husky/_");
    const result = await runPrepare(directory);
    expect(result).toEqual({ exitCode: 0, stderr: "", installed: "install\n" });
    expect(hooksPathOf(directory)).toBe("");
  });

  test.each([".githooks", ".husky", "/somewhere/else"])(
    "keeps the custom hooks path %s and warns",
    async (hooksPath) => {
      const directory = repository(hooksPath);
      const result = await runPrepare(directory);
      expect(result.exitCode).toBe(0);
      expect(result.installed).toBe("");
      expect(result.stderr).toContain(`core.hooksPath is "${hooksPath}"`);
      expect(hooksPathOf(directory)).toBe(hooksPath);
    },
  );

  test("warns when the Husky path is not in the repository's own configuration", async () => {
    const directory = repository();
    const configuration = join(temporaryDirectory(), "gitconfig");
    write(configuration, "[core]\n\thooksPath = .husky/_\n");
    const result = await runPrepare(directory, { GIT_CONFIG_GLOBAL: configuration });
    expect(result.exitCode).toBe(0);
    expect(result.installed).toBe("");
    expect(result.stderr).toContain("could not unset core.hooksPath");
  });

  test("warns and exits 0 when lefthook cannot install", async () => {
    const result = await runPrepare(repository(undefined, 1));
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("lefthook install failed");
  });
});

function warningsOf(directory: string): string[] {
  const warnings: string[] = [];
  prepare({ ...processDependencies(directory), warn: (message) => warnings.push(message) });
  return warnings;
}

describe("prepare in process", () => {
  test("installs, migrates from Husky and keeps a custom path", () => {
    const fresh = repository();
    const husky = repository(".husky/_");
    const custom = repository(".githooks");
    expect(warningsOf(fresh)).toEqual([]);
    expect(warningsOf(husky)).toEqual([]);
    expect(hooksPathOf(husky)).toBe("");
    expect(warningsOf(custom).join("")).toContain(".githooks");
    expect(hooksPathOf(custom)).toBe(".githooks");
  });

  test("installs nothing when the Husky path cannot be unset", () => {
    const calls: string[] = [];
    prepare({
      readState: () => ({ atRepositoryRoot: true, hooksPath: ".husky/_" }),
      unsetHooksPath: () => false,
      installHooks: () => {
        calls.push("install");
        return true;
      },
      warn: (message) => calls.push(message),
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("could not unset core.hooksPath");
  });

  test("reports a failed install on standard error by default", () => {
    const standardError = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      prepare(processDependencies(repository(undefined, 1)));
      expect(standardError).toHaveBeenCalledWith(
        expect.stringContaining("lefthook install failed"),
      );
    } finally {
      standardError.mockRestore();
    }
  });

  test("treats a machine without git as outside git", () => {
    const calls: string[] = [];
    prepare({
      ...processDependencies(repository(), "no-such-git-executable"),
      installHooks: () => {
        calls.push("install");
        return true;
      },
      warn: (message) => calls.push(message),
    });
    expect(calls).toEqual([]);
  });
});
