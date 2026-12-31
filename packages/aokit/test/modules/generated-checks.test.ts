import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { buildSelection } from "./support/index.ts";

const binaries = join(import.meta.dir, "..", "..", "..", "..", "node_modules");
const scratch: string[] = [];

/** Bun's linker hoists `@types/node` only here, so `types: ["node"]` needs its own link. */
async function linkNodeTypes(directory: string): Promise<void> {
  const types = join(directory, "tests", "node_modules", "@types");
  await mkdir(types, { recursive: true });
  await symlink(
    join(binaries, ".bun", "node_modules", "@types", "node"),
    join(types, "node"),
    "dir",
  );
}

/**
 * Renders a single-layout selection as `aokit create` does, Lockfile included, with a
 * `node_modules` linked to the repository's.
 */
async function createProject(modules: readonly string[]): Promise<string> {
  const built = await buildSelection(modules, "single", {}, { format: true });
  if (!built.ok) throw new Error(built.error.message);
  const directory = await mkdtemp(join(tmpdir(), "aokit-generated-checks-"));
  scratch.push(directory);
  const files = built.plan.vfs
    .paths()
    .map((path) => [path, built.plan.vfs.read(path) ?? ""] as const);
  await Promise.all(
    [...files, ["aokit.lock.json", built.lockfileText] as const].map(async ([path, content]) => {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content);
    }),
  );
  await symlink(binaries, join(directory, "node_modules"), "dir");
  await linkNodeTypes(directory);
  return directory;
}

function run(directory: string, args: readonly string[]): { exitCode: number; output: string } {
  const result = Bun.spawnSync([process.execPath, ...args], { cwd: directory });
  return {
    exitCode: result.exitCode,
    output: result.stdout.toString() + result.stderr.toString(),
  };
}

function lint(directory: string, paths: readonly string[]): { exitCode: number; output: string } {
  return run(directory, [
    join(binaries, "oxlint", "bin", "oxlint"),
    "--type-aware",
    "--deny-warnings",
    "-c",
    "./.oxlintrc.json",
    ...paths,
  ]);
}

afterEach(async () => {
  await Promise.all(
    scratch.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("the checks of a fresh Project", () => {
  test("the shipped format check passes with husky and oxc", async () => {
    const directory = await createProject(["oxc", "husky", "commitlint"]);
    const { exitCode, output } = run(directory, [
      join(binaries, "oxfmt", "bin", "oxfmt"),
      "--check",
    ]);
    expect(exitCode, output).toBe(0);
  }, 60_000);

  test.each([
    ["the husky and commitlint scripts", ["oxc", "husky", "commitlint"], ["scripts"]],
    [
      "the scripts and the ADR support of vitest",
      ["oxc", "vitest", "adr-docs", "husky", "commitlint"],
      ["scripts", "tests/support"],
    ],
    ["every test file of bun-test", ["oxc", "bun-test", "adr-docs"], ["tests"]],
  ])(
    "%s pass the shipped lint",
    async (_name, modules, paths) => {
      const { exitCode, output } = lint(await createProject(modules), paths);
      expect(exitCode, output).toBe(0);
    },
    60_000,
  );

  test("the scripts typecheck under their shipped tsconfig", async () => {
    const directory = await createProject(["oxc", "husky", "commitlint"]);
    const { exitCode, output } = run(directory, [
      join(binaries, "typescript7", "bin", "tsc"),
      "-p",
      "scripts",
    ]);
    expect(exitCode, output).toBe(0);
  }, 60_000);
});
