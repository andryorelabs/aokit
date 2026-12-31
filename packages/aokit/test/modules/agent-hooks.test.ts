import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import {
  formatEdited,
  formatTarget,
} from "../../../../registry-src/agent-hooks/files/scripts/format-on-edit.ts";
import {
  checkOnStop,
  decideStop,
  reportTypecheck,
} from "../../../../registry-src/agent-hooks/files/scripts/typecheck-on-stop.ts";
import agentHooks from "../../../../registry-src/agent-hooks/module.ts";
import agentSetup from "../../../../registry-src/agent-setup/module.ts";
import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { writeRegistrySourceFixture } from "../../../../tools/registry-build/fixture.ts";
import { runCommand } from "../../src/cli/command.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { removeCommand } from "../../src/cli/commands/remove.ts";
import { cliVersion } from "../../src/cli/version.ts";
import { buildSelection } from "./support/index.ts";

const settingsPath = ".claude/settings.json";
const binaries = join(import.meta.dir, "../../../../node_modules");
const registrySources = join(import.meta.dir, "../../../../registry-src");
const formatScript = "scripts/agents/format-on-edit.ts";
const stopScript = "scripts/agents/typecheck-on-stop.ts";

const scratch: string[] = [];
let directory = "";

async function scratchDirectory(): Promise<string> {
  const created = await realpath(await mkdtemp(join(tmpdir(), "aokit-agent-hooks-")));
  scratch.push(created);
  return created;
}

beforeEach(async () => {
  directory = await scratchDirectory();
});

afterEach(async () => {
  await Promise.all(scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function write(path: string, content: string): Promise<string> {
  const full = join(directory, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
  return full;
}

const edited = (path: string) => ({ tool_name: "Edit", tool_input: { file_path: path } });

describe("formatTarget", () => {
  test("returns the edited file, resolved against the Project", async () => {
    const root = join(directory, "app");
    const file = await write("app/src/a.ts", "export const a = 1;\n");
    expect(formatTarget(edited(file), root)).toBe(file);
    expect(formatTarget(edited("src/a.ts"), root)).toBe(file);
  });

  test("skips a path outside the Project, also through a link", async () => {
    const root = join(directory, "app");
    const outside = await write("outside/b.ts", "");
    await mkdir(root, { recursive: true });
    await symlink(join(directory, "outside"), join(root, "link"), "dir");
    expect(formatTarget(edited(outside), root)).toBeUndefined();
    expect(formatTarget(edited("../outside/b.ts"), root)).toBeUndefined();
    expect(formatTarget(edited("link/b.ts"), root)).toBeUndefined();
  });

  test("skips a deleted file, a directory and an unsupported type", async () => {
    await write("src/image.png", "");
    await write("folder.ts/inner", "");
    expect(formatTarget(edited("src/gone.ts"), directory)).toBeUndefined();
    expect(formatTarget(edited("folder.ts"), directory)).toBeUndefined();
    expect(formatTarget(edited("src/image.png"), directory)).toBeUndefined();
  });

  test.each([{}, { tool_input: {} }, { tool_input: { file_path: 3 } }, null, "text"])(
    "skips input without a path: %j",
    (input) => {
      expect(formatTarget(input, directory)).toBeUndefined();
    },
  );
});

describe("decideStop", () => {
  test.each(["a.ts", "a.tsx", "a.mts", "a.cts"])("typechecks when %s changed", (file) => {
    expect(decideStop({ stop_hook_active: false }, ["README.md", file])).toBe("typecheck");
  });

  test("skips when no TypeScript file changed", () => {
    expect(decideStop({}, ["README.md", "src/a.js"])).toBe("skip");
    expect(decideStop({}, [])).toBe("skip");
  });

  test("lets the agent stop on the second pass", () => {
    expect(decideStop({ stop_hook_active: true }, ["a.ts"])).toBe("skip");
  });

  test("typechecks when the changed files are unknown", () => {
    expect(decideStop({}, undefined)).toBe("typecheck");
  });
});

describe("reportTypecheck", () => {
  test("keeps a short output whole", () => {
    expect(reportTypecheck("typecheck", "a\nb\n")).toBe("`bun run typecheck` failed:\na\nb\n");
  });

  test("cuts a long output to 40 lines and says how many were left out", () => {
    const output = Array.from({ length: 100 }, (_, index) => `error ${index}`).join("\n");
    const lines = reportTypecheck("typecheck", output).trimEnd().split("\n");
    expect(lines).toHaveLength(40);
    expect(lines[1]).toBe("error 0");
    expect(lines.at(-1)).toBe("(62 more lines)");
  });
});

type Hook = (
  payload: string,
  root: string,
  output: { write(message: string): unknown },
) => number | Promise<number>;

/** Runs a hook on the scratch Project. */
async function runHook(hook: Hook, payload: string) {
  let stderr = "";
  const exitCode = await hook(payload, directory, {
    write: (message) => (stderr += message),
  });
  return { exitCode, stderr };
}

/**
 * Installs `script` as the Project's `oxfmt` through Bun, so `node_modules/.bin` gets the shim of
 * the running platform: a link on POSIX, an executable on Windows.
 */
async function installFormatter(script: string): Promise<void> {
  await write(
    "vendor/oxfmt/package.json",
    JSON.stringify({ name: "oxfmt", version: "0.0.0", bin: { oxfmt: "cli.js" } }),
  );
  await write("vendor/oxfmt/cli.js", `#!/usr/bin/env bun\n${script}\n`);
  await write(
    "package.json",
    JSON.stringify({ devDependencies: { oxfmt: "file:./vendor/oxfmt" } }),
  );
  const install = Bun.spawnSync([process.execPath, "install"], { cwd: directory });
  expect(install.exitCode).toBe(0);
}

/** A formatter that records the arguments it gets. */
async function fakeFormatter(): Promise<string> {
  const log = join(directory, "formatter.log");
  await installFormatter(
    `require("node:fs").appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");`,
  );
  return log;
}

describe("the format hook", () => {
  test("gives the formatter only the edited path", async () => {
    const log = await fakeFormatter();
    const file = await write("src/a.ts", "");
    expect(await runHook(formatEdited, JSON.stringify(edited(file)))).toMatchObject({
      exitCode: 0,
    });
    expect(await Bun.file(log).text()).toBe(`--no-error-on-unmatched-pattern ${file}\n`);
  });

  test("does nothing for a skipped path, or without a formatter", async () => {
    const file = await write("src/a.ts", "");
    expect(await runHook(formatEdited, JSON.stringify(edited(file)))).toMatchObject({
      exitCode: 0,
    });
    const log = await fakeFormatter();
    await runHook(formatEdited, JSON.stringify(edited("src/gone.ts")));
    expect(await Bun.file(log).exists()).toBe(false);
  });

  test("reports a formatter failure without blocking", async () => {
    await installFormatter('console.error("broken");\nprocess.exit(2);');
    const file = await write("src/a.ts", "");
    const result = await runHook(formatEdited, JSON.stringify(edited(file)));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("broken");
  });
});

/** A `package.json` whose `typecheck` prints many lines and fails. */
async function failingProject(): Promise<void> {
  await write(
    "fail.ts",
    'for (let i = 0; i < 100; i++) console.log("bad " + i);\nprocess.exit(1);\n',
  );
  await write("package.json", JSON.stringify({ scripts: { typecheck: "bun fail.ts" } }));
}

function git(...args: string[]): void {
  const identity = ["-c", "user.name=t", "-c", "user.email=t@t"];
  Bun.spawnSync(["git", ...identity, ...args], { cwd: directory });
}

describe("the stop hook", () => {
  test("returns the agent to work with at most 40 lines when the typecheck fails", async () => {
    await failingProject();
    const result = await runHook(checkOnStop, "{}");
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("bad 0");
    expect(result.stderr.trimEnd().split("\n").length).toBeLessThanOrEqual(40);
  });

  test("exits 0 on the second pass", async () => {
    await failingProject();
    const result = await runHook(checkOnStop, '{"stop_hook_active":true}');
    expect(result).toEqual({ exitCode: 0, stderr: "" });
  });

  test("follows the Git working tree", async () => {
    await failingProject();
    git("init", "-q");
    await write(".gitignore", "scripts/\n");
    git("add", "-A");
    git("commit", "-qm", "init");
    await write("notes.md", "");
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(0);
    await write("src/new file.ts", "");
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(2);
    git("add", "-A");
    git("commit", "-qm", "ts");
    git("mv", "src/new file.ts", "src/moved.md");
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(2);
  });

  test("runs every `*:typecheck` script and passes when all do", async () => {
    await write("package.json", JSON.stringify({ scripts: { "ext:typecheck": "bun -e 0" } }));
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(0);
    await write("package.json", JSON.stringify({ scripts: { "ext:typecheck": "exit 1" } }));
    const result = await runHook(checkOnStop, "{}");
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("bun run ext:typecheck");
  });

  test("does nothing without a typecheck script", async () => {
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(0);
    await write("package.json", "{}");
    expect((await runHook(checkOnStop, "{}")).exitCode).toBe(0);
  });
});

describe.each([formatEdited, checkOnStop])("malformed input to %p", (hook: Hook) => {
  test.each(["", "not json", "[1]", "null"])("does not block on %j", async (payload) => {
    const result = await runHook(hook, payload);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("hook input");
  });
});

test.each([formatScript, stopScript])("%s runs as the registered command", (script) => {
  const path = join(registrySources, "agent-hooks/files", script.replace("agents/", ""));
  const { exitCode, stderr } = Bun.spawnSync([process.execPath, path], {
    stdin: new Blob(["not json"]),
  });
  expect(exitCode).toBe(1);
  expect(stderr.toString()).toContain("hook input");
});

const settingsSchema = z.looseObject({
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

const command = (script: string) => `bun "$CLAUDE_PROJECT_DIR/${script}"`;

describe.each(["single", "monorepo"] as const)("agent-hooks (%s)", (layout) => {
  test("registers both hooks next to the guard of agent-setup", async () => {
    const built = await buildSelection(
      ["agent-setup", "agent-hooks"],
      layout,
      {},
      { format: true },
    );
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const { hooks } = settingsSchema.parse(JSON.parse(String(vfs.read(settingsPath))));
    expect(hooks.PostToolUse).toEqual([
      { matcher: "Edit|Write", hooks: [{ type: "command", command: command(formatScript) }] },
    ]);
    expect(hooks.Stop).toEqual([{ hooks: [{ type: "command", command: command(stopScript) }] }]);
    expect(hooks.PreToolUse).toHaveLength(1);
    expect(vfs.has(formatScript)).toBe(true);
    expect(vfs.has(stopScript)).toBe(true);
    expect(String(vfs.read("AGENTS.md"))).toContain("aokit:begin agent-hooks:agents");
  });
});

test("requires the Capability `agent:claude-setup`", async () => {
  const built = await buildSelection(["agent-hooks"], "single");
  expect(built.ok).toBe(false);
  expect(JSON.stringify(built)).toContain("agent:claude-setup");
});

describe("a rendered Project passes its own checks", () => {
  test("lint, format check, typecheck, knip and lint:agents", async () => {
    const built = await buildSelection(
      ["agent-setup", "agent-hooks", "oxc", "knip"],
      "single",
      {},
      { format: true },
    );
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    await Promise.all(vfs.paths().map((path) => write(path, String(vfs.read(path) ?? ""))));
    await write("aokit.lock.json", built.lockfileText);
    await symlink(binaries, join(directory, "node_modules"), "dir");
    const run = (args: readonly string[]) => {
      const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, ...args], {
        cwd: directory,
      });
      expect(exitCode, stdout.toString() + stderr.toString()).toBe(0);
    };
    const oxlint = join(binaries, "oxlint/bin/oxlint");
    run([oxlint, "--type-aware", "--deny-warnings", "-c", "./.oxlintrc.json", "scripts"]);
    run([join(binaries, "oxfmt/bin/oxfmt"), "--check"]);
    run([join(binaries, "typescript7/bin/tsc"), "-p", "scripts/agents"]);
    run([join(binaries, "knip/bin/knip.js"), "--include", "files,exports,types"]);
    run(["run", "lint:agents"]);
  }, 60_000);
});

const catalogSchema = z.looseObject({ dependencies: z.record(z.string(), z.string()) });

/** A Registry holding `agent-setup` and `agent-hooks` over the fixture Modules. */
async function publishRegistry(): Promise<string> {
  const source = await writeRegistrySourceFixture();
  const registry = await scratchDirectory();
  scratch.push(source);
  const manifests = {
    "agent-setup": parseManifest(agentSetup),
    "agent-hooks": parseManifest(agentHooks),
  };
  await Promise.all(
    Object.entries(manifests).map(async ([module, manifest]) => {
      await cp(join(registrySources, module), join(source, module), { recursive: true });
      await rm(join(source, module, "catalog.json"));
      await writeFile(
        join(source, module, "module.ts"),
        `export default ${JSON.stringify(manifest)};\n`,
      );
    }),
  );
  const catalogPath = join(source, "catalog/2026.11.0.json");
  const catalog = catalogSchema.parse(await Bun.file(catalogPath).json());
  catalog.dependencies["@types/bun"] = "^1.4.4";
  await writeFile(catalogPath, JSON.stringify(catalog));
  await buildRegistry(source, registry);
  return registry;
}

describe("removing agent-hooks", () => {
  test("drops its hook entries and keeps the owner's", async () => {
    const context = { version: cliVersion, env: {}, commands: [] };
    const flags = { yes: true, install: false };
    const app = join(directory, "app");
    const created = await runCommand(createCommand, context, {
      directory: app,
      modules: "agent-setup,agent-hooks",
      registry: await publishRegistry(),
      git: false,
      ...flags,
    });
    if (!created.ok) throw new Error(created.error.message);
    const path = join(app, settingsPath);
    const read = async () => settingsSchema.parse(await Bun.file(path).json());
    const owner = { matcher: "Edit", hooks: [{ type: "command", command: "echo edited" }] };
    const settings = await read();
    settings.hooks.PostToolUse?.push(owner);
    settings.hooks.Stop?.unshift(owner);
    await writeFile(path, `${JSON.stringify(settings, null, 2)}\n`);

    const removed = await runCommand(removeCommand, context, {
      module: "agent-hooks",
      directory: app,
      allowDirty: true,
      ...flags,
    });
    if (!removed.ok) throw new Error(removed.error.message);
    const after = await read();
    expect(after.hooks.PostToolUse).toEqual([owner]);
    expect(after.hooks.Stop).toEqual([owner]);
    expect(after.hooks.PreToolUse).toHaveLength(1);
    expect(await Bun.file(join(app, formatScript)).exists()).toBe(false);
    expect(await Bun.file(join(app, stopScript)).exists()).toBe(false);
  }, 30_000);
});
