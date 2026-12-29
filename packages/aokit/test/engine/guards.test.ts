import { expect, test } from "bun:test";

import { type Catalog, catalogSchema } from "@aokit/module";

import { isActive, selectedCapabilities } from "../../src/engine/guards.ts";
import {
  EngineError,
  type EngineContext,
  type EngineModule,
  buildPlan,
} from "../../src/engine/index.ts";
import { fixtureManifest } from "../helpers/fixture-manifest.ts";

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

const catalog: Catalog = catalogSchema.parse({
  dependencies: { always: "^1.0.0", guarded: "^2.0.0" },
});

/** A Module whose files contain their own `from` name. */
function moduleOf(manifest: Record<string, unknown>): EngineModule {
  return { manifest: fixtureManifest(manifest), readFile: (from) => `${from}\n` };
}

function build(
  modules: readonly EngineModule[],
  extra: Partial<Parameters<typeof buildPlan>[0]> = {},
) {
  return buildPlan({ modules, layout: "single", answers: {}, context, catalog, ...extra });
}

async function failureCode(run: Promise<unknown>): Promise<string> {
  const error = await run.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof EngineError)) {
    throw new Error("expected an EngineError", { cause: error });
  }
  return error.code;
}

const next = moduleOf({ name: "next", provides: ["web", "web:next"] });

const variants = moduleOf({
  name: "variants",
  files: [
    { from: "next.ts", to: "env.ts", target: "root", when: "web:next" },
    { from: "plain.ts", to: "env.ts", target: "root", unless: "web:next" },
  ],
});

test("complementary guards on one path render exactly one file", async () => {
  const withNext = await build([next, variants]);
  const withoutNext = await build([variants]);
  expect(withNext.vfs.read("env.ts")).toBe("next.ts\n");
  expect(withoutNext.vfs.read("env.ts")).toBe("plain.ts\n");
});

test("two active entries on one path still collide", async () => {
  const both = moduleOf({
    name: "both",
    provides: ["web"],
    files: [
      { from: "a.ts", to: "env.ts", target: "root", when: "web" },
      { from: "b.ts", to: "env.ts", target: "root", unless: "orm" },
    ],
  });
  expect(await failureCode(build([both]))).toBe("engine.path-collision");
});

test("`when` needs every Capability, `unless` rejects any, and matching is exact", () => {
  const capabilities = selectedCapabilities([
    next,
    moduleOf({ name: "vitest", provides: ["test-runner:vitest"] }),
  ]);
  expect([...capabilities]).toEqual(["web", "web:next", "test-runner:vitest"]);
  expect(isActive({}, capabilities)).toBe(true);
  expect(isActive({ when: ["web", "web:next"] }, capabilities)).toBe(true);
  expect(isActive({ when: ["web", "orm"] }, capabilities)).toBe(false);
  expect(isActive({ unless: ["orm", "web"] }, capabilities)).toBe(false);
  expect(isActive({ unless: ["orm", "jobs"] }, capabilities)).toBe(true);
  expect(isActive({ when: ["web"], unless: ["web:next"] }, capabilities)).toBe(false);
  expect(isActive({ when: ["test-runner"] }, capabilities)).toBe(false);
});

const undeclaredOp = {
  op: "addToArray",
  target: "web",
  extensionPoint: "web.providers",
  range: "^1",
  element: "Provider()",
};

test("a guarded out Op does not need its Extension point", async () => {
  const guarded = moduleOf({ name: "guarded", ops: [{ ...undeclaredOp, when: "web" }] });
  const active = moduleOf({ name: "active", ops: [{ ...undeclaredOp, unless: "web" }] });
  expect((await build([guarded])).changes.length).toBeGreaterThan(0);
  const error = await build([active]).catch((caught: unknown) => caught);
  expect(String(error)).toContain('extension point "web.providers@^1"');
});

test.each(["single", "monorepo"] as const)(
  "a guarded out dependency is in neither package.json nor the Plan's deps (%s)",
  async (layout) => {
    const module = moduleOf({
      name: "deps",
      deps: {
        dependencies: { always: { range: "catalog" } },
        devDependencies: { guarded: { range: "catalog", when: "web" } },
      },
    });
    const without = await build([module], { layout });
    expect(Object.keys(without.deps)).toEqual(["always"]);
    expect(String(without.vfs.read("package.json"))).not.toContain("guarded");

    const active = await build([next, module], { layout });
    expect(Object.keys(active.deps).toSorted()).toEqual(["always", "guarded"]);
    expect(String(active.vfs.read("package.json"))).toContain("guarded");
  },
);

test("a guarded out entry does not choose the package that receives dependencies", async () => {
  const module = moduleOf({
    name: "tool",
    files: [{ from: "a.ts", to: "a.ts", target: "db", when: "orm" }],
    deps: { dependencies: { always: { range: "catalog" } } },
  });
  const plan = await build([module], { layout: "monorepo" });
  expect(String(plan.vfs.read("package.json"))).toContain("always");
  expect(plan.vfs.has("packages/db/package.json")).toBe(false);
});

test("a file override whose own entry is guarded out is inert", async () => {
  const owner = moduleOf({
    name: "owner",
    files: [{ from: "owner.ts", to: "env.ts", target: "root" }],
  });
  const overrider = moduleOf({
    name: "overrider",
    files: [{ from: "overrider.ts", to: "env.ts", target: "root", when: "web" }],
    override: [{ file: "root:env.ts", reason: "replace" }],
  });
  expect((await build([owner, overrider])).vfs.read("env.ts")).toBe("owner.ts\n");
  expect((await build([next, owner, overrider])).vfs.read("env.ts")).toBe("overrider.ts\n");
});

/** An Op that adds one `package.json` script. */
function script(name: string): Record<string, unknown> {
  return {
    op: "mergeJson",
    target: "root",
    file: "package.json",
    value: { scripts: { [name]: name } },
  };
}

test("an Op override suppresses the other Module's Op even when its replacement is guarded out", async () => {
  const owner = moduleOf({ name: "owner", ops: [script("owned")] });
  const overrider = moduleOf({
    name: "overrider",
    ops: [{ ...script("replacement"), when: "web" }],
    override: [{ op: "mergeJson:root:package.json", reason: "replace" }],
  });
  const inactive = String((await build([owner, overrider])).vfs.read("package.json"));
  expect(inactive).not.toContain("owned");
  expect(inactive).not.toContain("replacement");
  const active = String((await build([next, owner, overrider])).vfs.read("package.json"));
  expect(active).not.toContain("owned");
  expect(active).toContain("replacement");
});

function trunkModule(value: Record<string, unknown>): EngineModule {
  return moduleOf({
    name: "ci",
    answers: { trunk: { type: "string", default: "main" } },
    ops: [{ op: "mergeJson", target: "root", file: "ci.json", value }],
  });
}

test("an Answer in an Op value is written and an unknown name stays literal", async () => {
  const module = trunkModule({ branches: ["main", "{{trunk}}"], other: "{{unknown}}" });
  const plan = await build([module], { answers: { ci: { trunk: "develop" } } });
  expect(JSON.parse(String(plan.vfs.read("ci.json")))).toEqual({
    branches: ["main", "develop"],
    other: "{{unknown}}",
  });
});

test("Answers are substituted after Targets, so an Answer cannot name a Target", async () => {
  const module = trunkModule({ cwd: "{{target:db}}", trunk: "{{trunk}}" });
  const plan = await build([module], { answers: { ci: { trunk: "{{target:db}}" } } });
  expect(JSON.parse(String(plan.vfs.read("ci.json")))).toEqual({
    cwd: "src/db",
    trunk: "{{target:db}}",
  });
});

test("an Answer with quotes is written intact; keys and values that are not strings are kept", async () => {
  const module = trunkModule({
    "{{trunk}}": ["{{trunk}}", 1, true, null, { deep: "a {{trunk}}" }],
  });
  const trunk = 'say "hi"\\';
  const plan = await build([module], { answers: { ci: { trunk } } });
  expect(JSON.parse(String(plan.vfs.read("ci.json")))).toEqual({
    "{{trunk}}": ['say "hi"\\', 1, true, null, { deep: 'a say "hi"\\' }],
  });
});
