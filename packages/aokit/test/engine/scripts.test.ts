import { afterEach, describe, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { writeRegistrySourceFixture } from "../../../../tools/registry-build/fixture.ts";
import { runCommand } from "../../src/cli/command.ts";
import { addCommand } from "../../src/cli/commands/add.ts";
import { removeCommand } from "../../src/cli/commands/remove.ts";
import { updateCommand } from "../../src/cli/commands/update.ts";
import { hashTrackedFile } from "../../src/drift/hash.ts";
import {
  EngineError,
  type EngineContext,
  type EngineModule,
  Vfs,
  buildPlan,
} from "../../src/engine/index.ts";
import { composeScripts } from "../../src/engine/scripts.ts";
import {
  cleanTemporaryDirectories,
  commandContext,
  createProject,
  editLockfileJson,
  temporaryDirectory,
} from "../diff/support.ts";
import { fixtureManifest } from "../helpers/fixture-manifest.ts";
import { objectAt, parseJsonObject } from "../helpers/update-json.ts";
import { buildSelection } from "../modules/support/index.ts";

afterEach(cleanTemporaryDirectories);

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

function scriptsIn(vfs: Vfs, path = "package.json"): Record<string, unknown> {
  const manifest = parseJsonObject(String(vfs.read(path)));
  return "scripts" in manifest ? objectAt(manifest, "scripts") : {};
}

/** A Module that merges `scripts` into the `package.json` of `target`. */
function scriptModule(
  name: string,
  scripts: Record<string, string>,
  target = "root",
): EngineModule {
  return {
    manifest: fixtureManifest({
      name,
      ops: [{ op: "mergeJson", target, file: "package.json", value: { scripts } }],
    }),
    readFile: () => "",
  };
}

async function build(
  modules: readonly EngineModule[],
  layout: "single" | "monorepo" = "single",
  base = Vfs.empty(),
) {
  return buildPlan({ modules, layout, answers: {}, context, base });
}

function scriptsNamed(...names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, `run-${name}`]));
}

describe("composeScripts", () => {
  test("orders the groups of `check` and sorts names within a group by codepoint", () => {
    const names = [
      "knip",
      "format:check",
      "lint:shadcn",
      "lint:agents",
      "lint:Zed",
      "lint",
      "web:typecheck",
      "ext:typecheck",
      "typecheck",
    ];
    const expected =
      "bun run typecheck && bun run ext:typecheck && bun run web:typecheck && bun run lint && bun run lint:Zed && bun run lint:agents && bun run lint:shadcn && bun run format:check && bun run knip";
    expect(composeScripts(scriptsNamed(...names)).check).toBe(expected);
    expect(composeScripts(scriptsNamed(...names.toReversed())).check).toBe(expected);
  });

  test.each(["lint:fix", "lint:docs", "lint:commits", "test", "test:e2e", "format:write", "build"])(
    "leaves `%s` out of `check`",
    (name) => {
      expect(composeScripts(scriptsNamed("lint", name)).check).toBe("bun run lint");
      expect(composeScripts(scriptsNamed(name)).check).toBeUndefined();
    },
  );

  test("`fix` formats, then applies the lint fixes, with the parts that exist", () => {
    expect(composeScripts(scriptsNamed("lint:fix", "format:write")).fix).toBe(
      "bun run format:write && bun run lint:fix",
    );
    expect(composeScripts(scriptsNamed("lint:fix")).fix).toBe("bun run lint:fix");
    expect(composeScripts(scriptsNamed("lint", "format:check")).fix).toBeUndefined();
  });

  test("`ci:local` installs, checks, lints the docs, tests and lints the commits", () => {
    expect(
      composeScripts(scriptsNamed("lint:commits", "test", "lint:docs", "lint"))["ci:local"],
    ).toBe(
      "bun install --frozen-lockfile && bun run check && bun run lint:docs && bun run test && bun run lint:commits",
    );
    expect(composeScripts(scriptsNamed("test"))["ci:local"]).toBe(
      "bun install --frozen-lockfile && bun run test",
    );
  });

  test("`ci:local` needs `check` or `test`", () => {
    expect(composeScripts(scriptsNamed("lint:docs", "lint:commits", "format:write"))).toEqual({
      fix: "bun run format:write",
    });
  });

  test("an existing `check` counts for `ci:local` even when nothing composes it", () => {
    expect(composeScripts({ check: "make check" })).toEqual({
      "ci:local": "bun install --frozen-lockfile && bun run check",
    });
  });

  test("nothing is composed without a part", () => {
    expect(composeScripts({})).toEqual({});
    expect(composeScripts(scriptsNamed("dev", "build", "test:e2e"))).toEqual({});
  });
});

describe("the root package.json of a Plan", () => {
  const lint = scriptModule("lint", { lint: "oxlint", "lint:fix": "oxlint --fix" });
  const types = scriptModule("types", { typecheck: "tsc" });
  const tests = scriptModule("tests", { test: "bun test" });

  test("gets the composed scripts under the owner `aokit`, whatever the Module order", async () => {
    const plan = await build([lint, types, tests]);
    const reversed = await build([tests, types, lint]);
    expect(scriptsIn(plan.vfs)).toEqual({
      check: "bun run typecheck && bun run lint",
      "ci:local": "bun install --frozen-lockfile && bun run check && bun run test",
      fix: "bun run lint:fix",
      lint: "oxlint",
      "lint:fix": "oxlint --fix",
      test: "bun test",
      typecheck: "tsc",
    });
    expect(reversed.vfs.read("package.json")).toBe(plan.vfs.read("package.json"));
    const change = plan.changes.find(({ path }) => path === "package.json");
    expect(change?.provenance).toContainEqual({
      module: "aokit",
      entry: { kind: "op", op: "compose-scripts" },
    });
  });

  test("stays untouched when no script takes part", async () => {
    const plan = await build([scriptModule("dev", { dev: "vite" })]);
    expect(scriptsIn(plan.vfs)).toEqual({ dev: "vite" });
    expect((await build([])).vfs.has("package.json")).toBe(false);
  });

  test("keeps an owner's composed script from the base tree", async () => {
    const base = Vfs.empty();
    base.write("package.json", JSON.stringify({ scripts: { check: "make check" } }));
    const scripts = scriptsIn((await build([lint], "single", base)).vfs);
    expect(scripts.check).toBe("make check");
    expect(scripts.fix).toBe("bun run lint:fix");
  });

  test("is the only one with composed scripts in `monorepo`", async () => {
    const web = scriptModule("web", { typecheck: "tsc", check: "own" }, "web");
    const plan = await build([lint, web], "monorepo");
    expect(scriptsIn(plan.vfs).check).toBe("bun run lint");
    const packages = plan.vfs.paths().filter((path) => path.endsWith("/package.json"));
    expect(packages).toHaveLength(1);
    for (const path of packages) {
      expect(scriptsIn(plan.vfs, path)).toEqual({ typecheck: "tsc", check: "own" });
    }
  });

  test.each(["check", "fix", "ci:local"])(
    "a Module that writes `%s` fails, naming the Module and the script",
    async (script) => {
      const error: unknown = await build([
        lint,
        scriptModule("greedy", { [script]: "mine" }),
      ]).catch((caught: unknown) => caught);
      if (!(error instanceof EngineError)) throw new Error("the build did not fail");
      expect(error.code).toBe("engine.reserved-script");
      expect(error.modules).toEqual(["greedy"]);
      expect(error.message).toContain('"greedy"');
      expect(error.message).toContain(`"${script}"`);
    },
  );

  test("a Module that ships a package.json with a composed script fails too", async () => {
    const shipped: EngineModule = {
      manifest: fixtureManifest({
        name: "shipped",
        files: [{ from: "package.json", to: "package.json", target: "root" }],
      }),
      readFile: () => JSON.stringify({ scripts: { check: "mine" } }),
    };
    const error: unknown = await build([shipped]).catch((caught: unknown) => caught);
    expect(error instanceof EngineError && error.code).toBe("engine.reserved-script");
  });
});

test.each(["single", "monorepo"] as const)(
  "first-party Modules compose the full gate (%s)",
  async (layout) => {
    const built = await buildSelection(
      ["oxc", "knip", "vite-react", "bun-test", "tailwind4", "base-ui", "shadcn", "shadcn-lint"],
      layout,
    );
    if (!built.ok) throw new Error(built.error.message);
    expect(scriptsIn(built.plan.vfs)).toMatchObject({
      check:
        "bun run typecheck && bun run lint && bun run lint:shadcn && bun run format:check && bun run knip",
      fix: "bun run format:write && bun run lint:fix",
      "ci:local": "bun install --frozen-lockfile && bun run check && bun run test",
    });
  },
);

/** A fixture Module source whose only content is the root scripts it adds. */
function scriptModuleSource(
  name: string,
  version: string,
  capability: string,
  scripts: Record<string, string>,
): string {
  return `export default ${JSON.stringify({
    name,
    version,
    description: "Fixture Module.",
    provides: [capability],
    ops: [{ op: "mergeJson", target: "root", file: "package.json", value: { scripts } }],
  })};\n`;
}

/** A new Registry source per Release, because a Module source is imported once per path. */
async function sourceWith(version: string, scripts: Record<string, string>): Promise<string> {
  const source = await writeRegistrySourceFixture();
  await writeFile(
    join(source, "oxc/module.ts"),
    scriptModuleSource("oxc", version, "lint", scripts),
  );
  await writeFile(
    join(source, "knip/module.ts"),
    scriptModuleSource("knip", "2.1.0", "unused-code", { knip: "knip" }),
  );
  return source;
}

const read = (directory: string) => readFile(join(directory, "package.json"), "utf8");

async function project(): Promise<{ directory: string; registry: string }> {
  const registry = await temporaryDirectory();
  await buildRegistry(await sourceWith("1.0.0", { lint: "oxlint" }), registry);
  return { directory: await createProject(registry), registry };
}

async function publishUpdate(registry: string, added: string): Promise<void> {
  const source = await sourceWith("1.1.0", { lint: "oxlint", [added]: "added" });
  const catalog = parseJsonObject(await readFile(join(source, "catalog/2026.11.0.json"), "utf8"));
  await writeFile(
    join(source, "catalog/2026.11.1.json"),
    JSON.stringify({ ...catalog, release: "2026.11.1" }),
  );
  await buildRegistry(source, registry);
}

async function checkOf(directory: string): Promise<unknown> {
  return objectAt(parseJsonObject(await read(directory)), "scripts").check;
}

async function editCheck(directory: string): Promise<void> {
  const text = await read(directory);
  await writeFile(
    join(directory, "package.json"),
    text.replace('"check": "bun run lint"', '"check": "make check"'),
  );
  expect(await checkOf(directory)).toBe("make check");
}

describe("composed scripts in an existing Project", () => {
  const flags = { yes: true, install: false, allowDirty: true };

  test("`add` and `remove` recompute them", async () => {
    const { directory } = await project();
    expect(await checkOf(directory)).toBe("bun run lint");
    const added = await runCommand(addCommand, commandContext, {
      directory,
      modules: ["knip"],
      ...flags,
    });
    if (!added.ok) throw new Error(added.error.message);
    expect(await checkOf(directory)).toBe("bun run lint && bun run knip");
    const removed = await runCommand(removeCommand, commandContext, {
      directory,
      module: "knip",
      ...flags,
    });
    if (!removed.ok) throw new Error(removed.error.message);
    expect(await checkOf(directory)).toBe("bun run lint");
  });

  test("`update` recomputes an unedited `check`", async () => {
    const { directory, registry } = await project();
    await publishUpdate(registry, "lint:agents");
    const updated = await runCommand(updateCommand, commandContext, { directory, ...flags });
    if (!updated.ok) throw new Error(updated.error.message);
    expect(await checkOf(directory)).toBe("bun run lint && bun run lint:agents");
  });

  test("an edited `check` survives an `update` that composes the same value", async () => {
    const { directory, registry } = await project();
    await editCheck(directory);
    await publishUpdate(registry, "dev");
    const updated = await runCommand(updateCommand, commandContext, { directory, ...flags });
    if (!updated.ok) throw new Error(updated.error.message);
    expect(objectAt(parseJsonObject(await read(directory)), "scripts").dev).toBe("added");
    expect(await checkOf(directory)).toBe("make check");
  });

  test("an edited `check` is a Conflict when `update` composes another value", async () => {
    const { directory, registry } = await project();
    await editCheck(directory);
    await publishUpdate(registry, "lint:agents");
    const updated = await runCommand(updateCommand, commandContext, { directory, ...flags });
    expect(updated).toMatchObject({
      ok: false,
      error: { code: "MERGE_CONFLICTS" },
      data: { conflicts: [{ path: "package.json" }] },
    });
    expect(await read(directory)).toContain('"check": "make check"');
  });
});

async function editScripts(
  directory: string,
  edit: (scripts: Record<string, unknown>) => void,
): Promise<void> {
  const manifest = parseJsonObject(await read(directory));
  edit(objectAt(manifest, "scripts"));
  await writeFile(join(directory, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Rewrites a Project into what a CLI without composed scripts left on disk. */
async function predateComposition(directory: string): Promise<void> {
  await editScripts(directory, (scripts) => {
    delete scripts.check;
    delete scripts.fix;
    delete scripts["ci:local"];
  });
  const bytes = new TextEncoder().encode(await read(directory));
  await editLockfileJson(directory, (lockfile) => {
    const entry = objectAt(lockfile, "files", "package.json");
    entry.owners = ["oxc"];
    entry.hash = hashTrackedFile("package.json", bytes);
  });
}

async function scriptsOnDisk(directory: string): Promise<Record<string, unknown>> {
  return objectAt(parseJsonObject(await read(directory)), "scripts");
}

/** A Project from a CLI without composed scripts, with scripts its owner added since. */
async function oldProject(owned: Record<string, string>) {
  const created = await project();
  await predateComposition(created.directory);
  await editScripts(created.directory, (scripts) => Object.assign(scripts, owned));
  return created;
}

describe("a Project that predates the composed scripts", () => {
  const flags = { yes: true, install: false, allowDirty: true };

  async function update(directory: string): Promise<void> {
    const updated = await runCommand(updateCommand, commandContext, { directory, ...flags });
    if (!updated.ok) throw new Error(updated.error.message);
  }

  async function addKnip(directory: string): Promise<void> {
    const added = await runCommand(addCommand, commandContext, {
      directory,
      modules: ["knip"],
      ...flags,
    });
    if (!added.ok) throw new Error(added.error.message);
  }

  test("gets them from `update` when its package.json has an owner's edit", async () => {
    const { directory, registry } = await oldProject({ mine: "echo mine" });
    await publishUpdate(registry, "lint:fix");
    await update(directory);
    expect(await scriptsOnDisk(directory)).toMatchObject({
      check: "bun run lint",
      fix: "bun run lint:fix",
      "ci:local": "bun install --frozen-lockfile && bun run check",
      mine: "echo mine",
    });
  });

  test("gets them from `add` without a Conflict", async () => {
    const { directory } = await oldProject({ mine: "echo mine" });
    await addKnip(directory);
    expect(await scriptsOnDisk(directory)).toEqual({
      check: "bun run lint && bun run knip",
      "ci:local": "bun install --frozen-lockfile && bun run check",
      knip: "knip",
      lint: "oxlint",
      mine: "echo mine",
    });
  });

  test("keeps an owner's own `check` and gets the others", async () => {
    const { directory } = await oldProject({ check: "make check" });
    await addKnip(directory);
    expect(await scriptsOnDisk(directory)).toMatchObject({
      check: "make check",
      "ci:local": "bun install --frozen-lockfile && bun run check",
      knip: "knip",
    });
  });

  test("a `check` its owner deletes after that stays deleted", async () => {
    const { directory, registry } = await oldProject({ mine: "echo mine" });
    await addKnip(directory);
    await editScripts(directory, (scripts) => delete scripts.check);
    await publishUpdate(registry, "dev");
    await update(directory);
    const scripts = await scriptsOnDisk(directory);
    expect(scripts.dev).toBe("added");
    expect(scripts).not.toHaveProperty("check");
  });

  test("an unparseable package.json is a Conflict, not a crash", async () => {
    const { directory } = await oldProject({});
    await writeFile(join(directory, "package.json"), "{ broken\n");
    const added = await runCommand(addCommand, commandContext, {
      directory,
      modules: ["knip"],
      ...flags,
    });
    expect(added).toMatchObject({ ok: false, error: { code: "MERGE_CONFLICTS" } });
  });
});
