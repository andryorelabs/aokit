import { afterAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { runCommand } from "../../src/cli/command.ts";
import { addCommand } from "../../src/cli/commands/add.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { removeCommand } from "../../src/cli/commands/remove.ts";
import { cliVersion } from "../../src/cli/version.ts";
import { buildSelection } from "./support/index.ts";

const sourceRoot = join(import.meta.dir, "../../../../registry-src");

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const commitMessageHook = {
  jobs: [{ name: "commitlint", run: "bun x --no-install commitlint --edit {1}" }],
};

const fixStagedJob = { name: "fix-staged", run: "bun scripts/pre-commit.ts" };

function prePushHook(trunk: string) {
  return {
    jobs: [{ name: "pre-push", run: `bun scripts/pre-push.ts ${trunk}`, use_stdin: true }],
  };
}

async function render(...parameters: Parameters<typeof buildSelection>) {
  const built = await buildSelection(...parameters);
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  return {
    hooks: z.record(z.string(), z.unknown()).parse(parse(String(vfs.read("lefthook.yml")))),
    manifest: packageSchema.parse(JSON.parse(String(vfs.read("package.json")))),
    agents: String(vfs.read("AGENTS.md")),
    paths: vfs.paths(),
  };
}

test.each(["single", "monorepo"] as const)(
  "lefthook with commitlint renders the commit-msg job and no Husky file (%s)",
  async (layout) => {
    const { hooks, paths } = await render(["lefthook", "oxc", "commitlint"], layout);
    expect(hooks["pre-commit"]).toEqual({ piped: true, jobs: [fixStagedJob] });
    expect(hooks["commit-msg"]).toEqual(commitMessageHook);
    expect(hooks["pre-push"]).toEqual(prePushHook("main"));
    expect(paths.filter((path) => path.startsWith(".husky/"))).toEqual([]);
  },
);

test("lefthook without commitlint has no commit-msg job", async () => {
  const { hooks } = await render(["lefthook", "oxc"], "single");
  expect(hooks).not.toHaveProperty("commit-msg");
  expect(hooks["pre-push"]).toEqual(prePushHook("main"));
});

test("the .env.keys guard runs before the fix, and only with env:encryption", async () => {
  const guarded = await render(["lefthook", "oxc", "dotenvx"], "single");
  expect(guarded.hooks["pre-commit"]).toEqual({
    piped: true,
    jobs: [{ name: "refuse-env-keys", run: "bun scripts/refuse-env-keys.ts" }, fixStagedJob],
  });
  expect(guarded.paths).toContain("scripts/refuse-env-keys.ts");
  const { paths } = await render(["lefthook", "oxc"], "single");
  expect(paths).not.toContain("scripts/refuse-env-keys.ts");
});

test("lefthook leaves unstaged hunks to the pre-commit script, in that hook only", async () => {
  const { hooks, paths } = await render(["lefthook", "oxc"], "single");
  expect(hooks.rc).toBe("scripts/lefthook-rc.sh");
  expect(paths).toContain("scripts/lefthook-rc.sh");
});

test.skipIf(process.platform === "win32").each([
  ["pre-commit", "run --no-stage-fixed"],
  ["pre-push", "run"],
])("the rc file gives %s the arguments `%s`", (hook, expected) => {
  const rc = join(sourceRoot, "lefthook/files/scripts/lefthook-rc.sh");
  const { stdout } = Bun.spawnSync([
    "sh",
    "-c",
    `. "${rc}"; echo "$@"`,
    `.git/hooks/${hook}`,
    "run",
  ]);
  expect(stdout.toString().trim()).toBe(expected);
});

test.each(["single", "monorepo"] as const)(
  "lefthook installs its hooks from the prepare script (%s)",
  async (layout) => {
    const { manifest, paths } = await render(["lefthook", "oxc"], layout);
    expect(manifest.scripts.prepare).toBe("bun scripts/prepare.ts");
    expect(manifest.devDependencies.lefthook).toBe("^2.3.3");
    expect(manifest.devDependencies["@types/bun"]).toBeDefined();
    for (const path of ["scripts/prepare.ts", "scripts/pre-push.ts", "scripts/tsconfig.json"]) {
      expect(paths).toContain(path);
    }
  },
);

test("the trunk Answer reaches the pre-push job and the agents Region", async () => {
  const { hooks, agents } = await render(["lefthook", "oxc"], "single", {
    lefthook: { trunk: "develop" },
  });
  expect(hooks["pre-push"]).toEqual(prePushHook("develop"));
  expect(agents).toContain("aokit:begin lefthook:agents");
  expect(agents).toContain("the trunk (`develop`)");
});

test("lefthook declares the same trunk Answer as husky and commitlint", async () => {
  const schema = z.object({ default: z.object({ answers: z.object({ trunk: z.unknown() }) }) });
  const [lefthook, husky, commitlint] = await Promise.all(
    ["lefthook", "husky", "commitlint"].map(async (name) =>
      schema.parse(await import(join(sourceRoot, name, "module.ts"))),
    ),
  );
  expect(lefthook?.default.answers.trunk).toBeDefined();
  expect(lefthook?.default.answers.trunk).toEqual(husky?.default.answers.trunk);
  expect(lefthook?.default.answers.trunk).toEqual(commitlint?.default.answers.trunk);
});

test("lefthook without a linter and a formatter fails naming the Capability", async () => {
  const built = await buildSelection(["lefthook"], "single");
  expect(built.ok).toBe(false);
  if (built.ok) return;
  expect(built.error.message).toMatch(/"(lint|format)"/);
});

test.each([
  ["husky", ["lefthook", "oxc", "husky"], "git-hooks"],
  ["lint-staged", ["lefthook", "oxc", "lint-staged"], "staged-checks"],
])("lefthook with %s fails on the shared Capability", async (other, selection, capability) => {
  const built = await buildSelection(selection, "single");
  expect(built.ok).toBe(false);
  if (built.ok) return;
  expect(built.error.message).toContain(`"${capability}"`);
  expect(built.error.message).toContain("lefthook");
  expect(built.error.message).toContain(other);
});

test.each(["scripts/pre-push.ts", "scripts.tsconfig.json"])(
  "lefthook ships the same %s as husky, byte for byte",
  (file) => {
    const [lefthook, husky] = ["lefthook", "husky"].map((name) =>
      readFileSync(join(sourceRoot, name, "files", file)),
    );
    expect(husky === undefined ? undefined : lefthook?.equals(husky)).toBe(true);
  },
);

const scratch: string[] = [];

afterAll(() => {
  for (const directory of scratch) rmSync(directory, { recursive: true, force: true });
});

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "aokit-switch-"));
  scratch.push(directory);
  return directory;
}

/** The `aokit` commands of the how-to, in order, as argument lists. */
function documentedCommands(): string[][] {
  const guide = readFileSync(
    join(import.meta.dir, "../../../../docs/how-to/switch-to-lefthook.md"),
    "utf8",
  );
  return [...guide.matchAll(/^\s*aokit (.+)$/gmu)].map(([, command = ""]) => command.split(" "));
}

test("the how-to's commands take a Husky Project to lefthook with no .husky/ file", async () => {
  const registry = temporaryDirectory();
  cpSync(join(sourceRoot, "../registry"), registry, { recursive: true });
  await buildRegistry(sourceRoot, registry, { includePending: true });
  const directory = join(temporaryDirectory(), "app");
  const context = { version: cliVersion, env: {}, commands: [] };
  const created = await runCommand(createCommand, context, {
    directory,
    registry,
    modules: "oxc,husky,commitlint,lint-staged",
    yes: true,
    install: false,
    git: false,
  });
  if (!created.ok) throw new Error(created.error.message);
  expect(existsSync(join(directory, ".husky/commit-msg"))).toBe(true);

  const commands = documentedCommands();
  expect(commands).toEqual([
    ["remove", "husky", "--cascade"],
    ["add", "lefthook", "commitlint", "--allow-dirty"],
  ]);
  const removed = await runCommand(removeCommand, context, {
    module: "husky",
    cascade: true,
    directory,
    install: false,
    allowDirty: true,
  });
  if (!removed.ok) throw new Error(removed.error.message);
  expect(existsSync(join(directory, "commitlint.config.mjs"))).toBe(false);
  const added = await runCommand(addCommand, context, {
    modules: ["lefthook", "commitlint"],
    directory,
    install: false,
    allowDirty: true,
    yes: true,
  });
  if (!added.ok) throw new Error(added.error.message);

  expect(added.data).toMatchObject({ conflicts: [] });
  const paths = [...new Bun.Glob("**/*").scanSync({ cwd: directory, dot: true })];
  expect(paths.filter((path) => path.startsWith(".husky"))).toEqual([]);
  const hooks: unknown = parse(readFileSync(join(directory, "lefthook.yml"), "utf8"));
  expect(hooks).toMatchObject({
    "pre-commit": { jobs: [fixStagedJob] },
    "commit-msg": commitMessageHook,
    "pre-push": prePushHook("main"),
  });
}, 30_000);
