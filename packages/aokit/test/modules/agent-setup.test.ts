import { afterEach, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import agentSetup from "../../../../registry-src/agent-setup/module.ts";
import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { writeRegistrySourceFixture } from "../../../../tools/registry-build/fixture.ts";
import { runCommand } from "../../src/cli/command.ts";
import { addCommand } from "../../src/cli/commands/add.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { updateCommand } from "../../src/cli/commands/update.ts";
import { cliVersion } from "../../src/cli/version.ts";
import { buildSelection } from "./support/index.ts";

const settingsPath = ".claude/settings.json";
const guardCommand = 'bun "$CLAUDE_PROJECT_DIR/scripts/agents/delete-guard.ts"';
const binaries = join(import.meta.dir, "../../../../node_modules");
const sourceDirectory = join(import.meta.dir, "../../../../registry-src/agent-setup");

const settingsSchema = z.looseObject({
  permissions: z.looseObject({ deny: z.array(z.string()), allow: z.array(z.string()).optional() }),
  hooks: z.record(
    z.string(),
    z.array(
      z.looseObject({
        matcher: z.string().optional(),
        hooks: z.array(z.looseObject({ command: z.string() })),
      }),
    ),
  ),
});
const packageSchema = z.looseObject({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const catalogSchema = z.looseObject({ dependencies: z.record(z.string(), z.string()) });

const scratch: string[] = [];

afterEach(async () => {
  await Promise.all(
    scratch.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function scratchDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-agent-setup-"));
  scratch.push(directory);
  return directory;
}

async function render(
  modules: readonly string[],
  layout: "single" | "monorepo" = "single",
  trunk = "main",
) {
  const built = await buildSelection(
    modules,
    layout,
    { "agent-setup": { trunk } },
    { format: true },
  );
  if (!built.ok) throw new Error(built.error.message);
  return built;
}

async function denyRules(trunk = "main"): Promise<string[]> {
  const { plan } = await render(["agent-setup"], "single", trunk);
  return settingsSchema.parse(JSON.parse(String(plan.vfs.read(settingsPath)))).permissions.deny;
}

/** The patterns of the rules of one tool, in list order. */
function patternsOf(tool: string, rules: readonly string[]): string[] {
  return rules.flatMap((rule) =>
    rule.startsWith(`${tool}(`) ? [rule.slice(tool.length + 1, -1)] : [],
  );
}

/** Bash rules as documented: `*` is any text, and every other character is literal. */
function denies(rules: readonly string[], command: string): boolean {
  return patternsOf("Bash", rules).some((pattern) => {
    const source = pattern
      .split("*")
      .map((literal) => literal.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${source}$`, "s").test(command);
  });
}

describe.each(["single", "monorepo"] as const)("agent-setup (%s)", (layout) => {
  test("writes the settings, the scripts and their dependency at the root", async () => {
    const { vfs } = (await render(["agent-setup"], layout)).plan;
    const settings = settingsSchema.parse(JSON.parse(String(vfs.read(settingsPath))));
    expect(settings.hooks).toEqual({
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: [{ type: "command", if: "Bash(rm *)", command: guardCommand }],
        },
      ],
    });
    expect(vfs.paths().filter((path) => path.startsWith("scripts/"))).toEqual([
      "scripts/agents/delete-guard.ts",
      "scripts/agents/lint-agents.ts",
      "scripts/agents/tsconfig.json",
    ]);
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.scripts["lint:agents"]).toBe("bun scripts/agents/lint-agents.ts");
    expect(manifest.scripts.check).toContain("bun run lint:agents");
    expect(manifest.devDependencies["@types/bun"]).toBeDefined();
  });

  test("appends a Region that says the rules are not a security boundary", async () => {
    const { vfs } = (await render(["agent-setup"], layout, "develop")).plan;
    const agents = String(vfs.read("AGENTS.md"));
    expect(agents).toContain("aokit:begin agent-setup:agents");
    expect(agents).toContain("the trunk (`develop`)");
    expect(agents).toContain("reduce mistakes");
    expect(agents).toContain("not a security boundary");
  });
});

test("a Project without agent-setup gets none of its files", async () => {
  const { vfs } = (await render(["oxc"])).plan;
  expect(
    vfs.paths().filter((path) => path === settingsPath || path.startsWith("scripts/agents")),
  ).toEqual([]);
});

test("renders next to husky, which also ships scripts and asks for the trunk", async () => {
  const built = await buildSelection(["agent-setup", "husky"], "single", {
    "agent-setup": { trunk: "develop" },
    husky: { trunk: "develop" },
  });
  if (!built.ok) throw new Error(built.error.message);
  expect(String(built.plan.vfs.read(settingsPath))).toContain("*:develop)");
  expect(built.plan.vfs.has("scripts/pre-push.ts")).toBe(true);
  expect(built.plan.vfs.has("scripts/agents/delete-guard.ts")).toBe(true);
});

async function ignoredByGit(paths: readonly string[]): Promise<string[]> {
  const directory = await scratchDirectory();
  const git = (args: readonly string[], input = "") =>
    Bun.spawnSync(["git", ...args], { cwd: directory, stdin: new Blob([input]) });
  git(["init", "-q"]);
  const patterns = patternsOf("Read", await denyRules());
  await writeFile(join(directory, ".gitignore"), `${patterns.join("\n")}\n`);
  return git(["check-ignore", "--no-index", "--stdin"], paths.join("\n"))
    .stdout.toString()
    .split("\n")
    .filter((path) => path !== "");
}

/**
 * The documented rules: deny is evaluated before allow, so an allow rule cannot reopen a file; the
 * patterns are gitignore patterns, and a later `!` pattern in the same deny list carves paths out.
 * Git itself is the reference for the patterns.
 */
describe("secret files", () => {
  test("denies .env and .env.* at any depth and leaves .env.example readable", async () => {
    const secrets = [
      ".env",
      ".env.local",
      ".env.keys",
      ".env.production.local",
      "apps/web/.env",
      "apps/web/.env.local",
    ];
    const readable = [
      ".env.example",
      "apps/web/.env.example",
      "src/env.ts",
      "docs/.environment.md",
    ];
    expect(await ignoredByGit([...secrets, ...readable])).toEqual(secrets);
  });

  test("relies on no allow rule, which could not win over a deny rule", async () => {
    const { vfs } = (await render(["agent-setup"])).plan;
    const settings = settingsSchema.parse(JSON.parse(String(vfs.read(settingsPath))));
    expect(settings.permissions.allow).toBeUndefined();
  });
});

const pushes = (branch: string): string[] => [
  `git push origin ${branch}`,
  `git push -u origin ${branch}`,
  `git push origin ${branch} --force`,
  `git push --force origin ${branch}`,
  `git push -f origin ${branch}`,
  `git push --force-with-lease origin ${branch}`,
  `git push origin +${branch}`,
  `git push origin +${branch} --no-verify`,
  `git push origin HEAD:${branch}`,
  `git push origin HEAD:${branch} --force`,
  `git push origin +HEAD:${branch}`,
  `git push origin feat/x:${branch}`,
  `git push origin :${branch}`,
  `git push origin --delete ${branch}`,
  `git push origin refs/heads/${branch}`,
  `git push origin HEAD:refs/heads/${branch}`,
  `git push origin HEAD:refs/heads/${branch} -f`,
  `git push origin feat/x ${branch}`,
];

describe("trunk pushes", () => {
  test.each([...pushes("develop"), ...pushes("main")])(
    "denies `%s` with trunk develop",
    async (command) => {
      expect(denies(await denyRules("develop"), command)).toBe(true);
    },
  );

  test("denies only main when main is the trunk, without duplicate rules", async () => {
    const rules = await denyRules("main");
    expect(new Set(rules).size).toBe(rules.length);
    expect(pushes("main").filter((command) => !denies(rules, command))).toEqual([]);
    expect(pushes("develop").filter((command) => denies(rules, command))).toEqual([]);
  });

  test.each([
    "git push",
    "git push origin feat/x",
    "git push origin feat/main",
    "git push origin main-page",
    "git push origin main:feat/x",
    "git push -u origin HEAD",
    "git pull origin main",
  ])("leaves `%s` alone", async (command) => {
    expect(denies(await denyRules("develop"), command)).toBe(false);
  });
});

async function writeProject(modules: readonly string[]): Promise<string> {
  const built = await render(modules);
  const directory = await scratchDirectory();
  const { vfs } = built.plan;
  const files = vfs.paths().map((path) => [path, vfs.read(path) ?? ""] as const);
  await Promise.all(
    [...files, ["aokit.lock.json", built.lockfileText] as const].map(async ([path, content]) => {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content);
    }),
  );
  await symlink(binaries, join(directory, "node_modules"), "dir");
  return directory;
}

function run(directory: string, args: readonly string[]): void {
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, ...args], {
    cwd: directory,
  });
  expect(exitCode, stdout.toString() + stderr.toString()).toBe(0);
}

describe("a rendered Project passes its own checks", () => {
  test("lint, format check, typecheck, knip and lint:agents", async () => {
    const directory = await writeProject(["agent-setup", "oxc", "knip"]);
    run(directory, [
      join(binaries, "oxlint/bin/oxlint"),
      "--type-aware",
      "--deny-warnings",
      "-c",
      "./.oxlintrc.json",
      "scripts",
    ]);
    run(directory, [join(binaries, "oxfmt/bin/oxfmt"), "--check"]);
    run(directory, [join(binaries, "typescript7/bin/tsc"), "-p", "scripts/agents"]);
    run(directory, [join(binaries, "knip/bin/knip.js"), "--include", "files,exports,types"]);
    run(directory, ["run", "lint:agents"]);
  }, 60_000);
});

/** Writes a Registry with `agent-setup` at a version, over the fixture `oxc` and `knip`. */
async function publish(registry: string, version: string, extraDeny?: string): Promise<void> {
  const source = await writeRegistrySourceFixture();
  scratch.push(source);
  const extra =
    extraDeny === undefined
      ? []
      : [
          {
            op: "mergeJson",
            target: "root",
            file: settingsPath,
            value: { permissions: { deny: [extraDeny] } },
          },
        ];
  const released = parseManifest(agentSetup);
  const manifest = { ...released, version, ops: [...released.ops, ...extra] };
  await cp(sourceDirectory, join(source, "agent-setup"), { recursive: true });
  await writeFile(
    join(source, "agent-setup/module.ts"),
    `export default ${JSON.stringify(manifest)};\n`,
  );
  await rm(join(source, "agent-setup/catalog.json"));
  const catalogPath = join(source, "catalog/2026.11.0.json");
  const catalog = catalogSchema.parse(await Bun.file(catalogPath).json());
  catalog.dependencies["@types/bun"] = "^1.4.4";
  await writeFile(catalogPath, JSON.stringify(catalog));
  if (version !== "1.0.0") {
    const next = { ...catalog, release: "2026.11.1" };
    await writeFile(join(source, "catalog/2026.11.1.json"), JSON.stringify(next));
  }
  await buildRegistry(source, registry);
}

async function readSettings(directory: string) {
  return settingsSchema.parse(JSON.parse(await Bun.file(join(directory, settingsPath)).text()));
}

describe("owner settings", () => {
  const context = { version: cliVersion, env: {}, commands: [] };
  const flags = { yes: true, install: false };
  const ownerHook = { matcher: "Edit", hooks: [{ type: "command", command: "echo edited" }] };
  const ownerSettings = {
    model: "sonnet",
    permissions: { allow: ["Bash(bun run check)"], deny: ["WebFetch"] },
    hooks: { PreToolUse: [ownerHook], Stop: [ownerHook] },
  };

  async function createProject(modules: string): Promise<{ directory: string; registry: string }> {
    const registry = await scratchDirectory();
    await publish(registry, "1.0.0");
    const directory = join(await scratchDirectory(), "app");
    const created = await runCommand(createCommand, context, {
      directory,
      modules,
      registry,
      git: false,
      ...flags,
    });
    if (!created.ok) throw new Error(created.error.message);
    return { directory, registry };
  }

  function add(directory: string, module: string) {
    return runCommand(addCommand, context, {
      directory,
      modules: [module],
      allowDirty: true,
      ...flags,
    });
  }

  /** Adds the owner's entries next to the generated ones, as an owner would after `create`. */
  async function editSettings(directory: string): Promise<void> {
    const settings = await readSettings(directory);
    settings.model = ownerSettings.model;
    settings.permissions.allow = ownerSettings.permissions.allow;
    settings.permissions.deny.unshift("WebFetch");
    settings.hooks.PreToolUse?.unshift(ownerHook);
    settings.hooks.Stop = [ownerHook];
    await writeFile(join(directory, settingsPath), `${JSON.stringify(settings, null, 2)}\n`);
  }

  async function expectBoth(directory: string): Promise<void> {
    const settings = await readSettings(directory);
    expect(settings.model).toBe("sonnet");
    expect(settings.permissions.allow).toEqual(["Bash(bun run check)"]);
    expect(settings.permissions.deny).toContain("WebFetch");
    expect(settings.hooks.Stop).toEqual([ownerHook]);
    expect(settings.hooks.PreToolUse).toHaveLength(2);
    expect(settings.hooks.PreToolUse).toContainEqual(ownerHook);
    expect(JSON.stringify(settings.hooks.PreToolUse)).toContain("delete-guard.ts");
    const reads = patternsOf("Read", settings.permissions.deny);
    expect(reads).toEqual([".env", ".env.*", "!.env.example"]);
  }

  test("entries added after `create` survive `add` and `update`", async () => {
    const { directory, registry } = await createProject("agent-setup");
    await editSettings(directory);
    const added = await add(directory, "oxc");
    if (!added.ok) throw new Error(added.error.message);
    await expectBoth(directory);
    await publish(registry, "1.1.0", "Bash(new rule)");
    const updated = await runCommand(updateCommand, context, {
      directory,
      allowDirty: true,
      ...flags,
    });
    if (!updated.ok) throw new Error(updated.error.message);
    await expectBoth(directory);
    expect((await readSettings(directory)).permissions.deny).toContain("Bash(new rule)");
  }, 30_000);

  test("`add agent-setup` never overwrites a settings file it does not track", async () => {
    const { directory } = await createProject("oxc");
    const text = JSON.stringify(ownerSettings, null, 2);
    await mkdir(join(directory, ".claude"));
    await writeFile(join(directory, settingsPath), text);
    expect(await add(directory, "agent-setup")).toMatchObject({
      ok: false,
      error: { code: "MERGE_CONFLICTS" },
      data: { conflicts: [{ path: settingsPath }] },
    });
    expect(await Bun.file(join(directory, settingsPath)).text()).toBe(text);
  }, 30_000);
});
