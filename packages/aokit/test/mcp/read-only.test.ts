import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { writeRegistrySourceFixture } from "../../../../tools/registry-build/fixture.ts";
import { stashRoot } from "../../src/apply/stash.ts";
import { openGit } from "../../src/git/index.ts";
import { runGitChecked } from "../../src/git/run.ts";
import { resolveProjectDirectory } from "../../src/mcp/directory.ts";
import { checkTool, diffTool, doctorTool } from "../../src/mcp/tools/read-only.ts";
import {
  builtRegistry,
  cleanTemporaryDirectories,
  createProject,
  editLockfileJson,
} from "../diff/support.ts";
import { objectAt } from "../helpers/update-json.ts";
import { type ServedRegistry, serveRegistry } from "../registry-remote/served-registry.ts";
import { callTool, connectClient, createInput, newWorkspace } from "./helpers.ts";

afterAll(cleanTemporaryDirectories);

/** One digest over the path and bytes of every file below a directory, `.git` included. */
function directoryHash(directory: string): string {
  const hash = createHash("sha256");
  const paths = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
  for (const path of paths) {
    hash.update(relative(directory, path)).update("\0").update(readFileSync(path));
  }
  return hash.digest("hex");
}

async function leaveStash(directory: string): Promise<string> {
  const leftover = join(await stashRoot(directory, (await openGit(directory)) ?? undefined), "old");
  mkdirSync(leftover, { recursive: true });
  writeFileSync(join(leftover, "leftover.txt"), "x");
  return leftover;
}

describe("the doctor tool", () => {
  test.each([true, false])(
    "reports drift and a leftover stash and changes no file (git: %p)",
    async (useGit) => {
      const directory = await createProject(await builtRegistry());
      if (useGit) await runGitChecked(directory, ["init", "-q"]);
      writeFileSync(join(directory, ".oxlintrc.json"), "{}\n");
      const leftover = await leaveStash(directory);
      const before = directoryHash(directory);

      const result = await callTool(await connectClient(), "doctor", { directory });

      expect(result.error?.code).toBe("DRIFT");
      expect(result.isError).toBe(true);
      expect(result.data).toMatchObject({
        clean: false,
        byState: { modified: [".oxlintrc.json"] },
        removedStashes: [],
      });
      const escapedLeftover = JSON.stringify(relative(directory, leftover)).slice(1, -1);
      expect(JSON.stringify(result.data?.problems)).toContain(escapedLeftover);
      expect(directoryHash(directory)).toBe(before);
    },
  );
});

/** A Project of the fixture Registry, repointed at a copy whose `oxc` has a newer version. */
async function outdatedProject(): Promise<string> {
  const directory = await createProject(await builtRegistry());
  const newer = await builtRegistry(async (source) => {
    const manifest = join(source, "oxc", "module.ts");
    const text = await readFile(manifest, "utf8");
    await writeFile(manifest, text.replace('version: "1.0.0",', 'version: "1.1.0",'));
  });
  await editLockfileJson(directory, (lockfile) => {
    objectAt(lockfile, "registries", "official").source = newer;
  });
  return directory;
}

describe("the check tool", () => {
  test("returns UPDATE_AVAILABLE with the Modules in the envelope and changes no file", async () => {
    const directory = await outdatedProject();
    const before = directoryHash(directory);
    const result = await callTool(await connectClient(), "check", { directory });
    expect(result.error?.code).toBe("UPDATE_AVAILABLE");
    expect(result.data).toEqual({
      modules: [{ name: "oxc", current: "1.0.0", available: "1.1.0", migration: false }],
    });
    expect(directoryHash(directory)).toBe(before);
  });
});

/** A Project whose Registry then publishes a Release that migrates and rewrites `oxc`. */
async function projectWithTargetRelease(): Promise<string> {
  const registry = await builtRegistry();
  const directory = await createProject(registry);
  const source = await writeRegistrySourceFixture();
  const manifest = join(source, "oxc", "module.ts");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8").replace(
      'version: "1.0.0",',
      'version: "1.1.0",\n  migrations: [{ from: "1.0.0", to: "1.1.0", stage: "before", script: "migrations/a.js" }],',
    ),
  );
  mkdirSync(join(source, "oxc", "migrations"), { recursive: true });
  writeFileSync(
    join(source, "oxc", "migrations", "a.ts"),
    'export default ({ vfs }) => vfs.write(".oxlintrc.json", "{}\\n");\n',
  );
  writeFileSync(join(source, "oxc", "files", ".oxlintrc.json"), '{ "ignorePatterns": ["x"] }\n');
  const catalog = join(source, "catalog", "2026.11.0.json");
  writeFileSync(
    join(source, "catalog", "2026.11.1.json"),
    readFileSync(catalog, "utf8").replace("2026.11.0", "2026.11.1"),
  );
  await buildRegistry(source, registry);
  await rm(source, { recursive: true, force: true });
  return directory;
}

describe("the diff tool", () => {
  test("with a target Release shows the changes and writes nothing", async () => {
    const directory = await projectWithTargetRelease();
    await runGitChecked(directory, ["init", "-q"]);
    const before = directoryHash(directory);
    const result = await callTool(await connectClient(), "diff", { directory, to: "2026.11.1" });
    expect(result.ok).toBe(true);
    expect(String(result.data?.diff)).toContain('+{ "ignorePatterns": ["x"] }');
    expect(directoryHash(directory)).toBe(before);
  });

  test("with `to` null compares the working tree with its own Render", async () => {
    const directory = await createProject(await builtRegistry());
    writeFileSync(join(directory, ".oxlintrc.json"), "{}\n");
    const result = await callTool(await connectClient(), "diff", { directory, to: null });
    expect(result.data?.files).toMatchObject([{ path: ".oxlintrc.json", status: "modified" }]);
  });

  test("requires `to` to be stated", async () => {
    const result = await callTool(await connectClient(), "diff", { directory: "/tmp" });
    expect(result.error?.code).toBe("INVALID_INPUT");
  });
});

describe("an untrusted Registry", () => {
  const saved = {
    XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  };
  let served: ServedRegistry;

  beforeAll(async () => {
    served = serveRegistry(await builtRegistry());
  });

  afterAll(async () => {
    await served.stop();
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
  });

  test.each([
    ["doctor", {}],
    ["check", {}],
    ["diff", { to: null }],
  ])("%s tells the agent that the owner has to trust it", async (name, extra) => {
    const directory = await createProject(await builtRegistry());
    process.env.XDG_CACHE_HOME = join(directory, "..", "cache");
    process.env.XDG_CONFIG_HOME = join(directory, "..", "config");
    await editLockfileJson(directory, (lockfile) => {
      objectAt(lockfile, "registries", "official").source = served.url;
    });

    const result = await callTool(await connectClient(), name, { directory, ...extra });

    expect(result.error?.code).toBe("REGISTRY_UNTRUSTED");
    expect(result.error?.message).toContain("127.0.0.1");
    expect(result.error?.message).not.toContain("--trust");
    expect(result.error?.fix).toContain("`trustedRegistries`");
    expect(result.error?.fix).not.toContain("--trust");
  });
});

describe("the guidance", () => {
  test("says when to use each tool and that update and remove are the owner's", async () => {
    const result = await callTool(await connectClient(), "get_guidance", { topic: "workflow" });
    const markdown = String(result.data?.markdown);
    for (const name of ["doctor", "check", "diff"]) expect(markdown).toContain(`Call \`${name}\``);
    expect(markdown).toContain("owner runs `aokit update` and `aokit remove` in the CLI");
  });
});

describe("the read-only tools", () => {
  test("are listed with readOnlyHint and the explicit inputs", async () => {
    const { tools } = await (await connectClient()).listTools();
    const listed = tools
      .filter((tool) => ["doctor", "check", "diff"].includes(tool.name))
      .map((tool) => [tool.name, tool.annotations?.readOnlyHint, tool.inputSchema.required]);
    expect(listed).toEqual([
      ["doctor", true, ["directory"]],
      ["check", true, ["directory"]],
      ["diff", true, ["directory", "to"]],
    ]);
  });

  test("none is destructive", () => {
    for (const tool of [doctorTool, checkTool, diffTool]) {
      expect(tool.annotations).toMatchObject({ destructiveHint: false, idempotentHint: true });
    }
  });

  test("resolve `..` segments of a directory that does not exist yet", async () => {
    const workspace = newWorkspace();
    try {
      expect(await resolveProjectDirectory({ directory: `${workspace}/missing/../app` })).toEqual({
        ok: true,
        directory: join(workspace, "app"),
      });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test("refuse a relative directory with the error of the plan tools", async () => {
    const client = await connectClient();
    const planned = await callTool(client, "plan", createInput("relative-app"));
    expect(planned.error?.code).toBe("INVALID_INPUT");
    const calls = [
      callTool(client, "doctor", { directory: "relative-app" }),
      callTool(client, "check", { directory: "relative-app" }),
      callTool(client, "diff", { directory: "relative-app", to: null }),
    ];
    for (const result of await Promise.all(calls)) {
      expect(result.error).toEqual(planned.error);
    }
  });
});
