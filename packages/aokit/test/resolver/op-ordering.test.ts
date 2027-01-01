import { expect, test } from "bun:test";

import { parseManifest, type ModuleManifest, type ModuleManifestInput } from "@aokit/module";

import { resolve } from "../../src/resolver/resolve.ts";

function mod(input: Omit<ModuleManifestInput, "version" | "description">): ModuleManifest {
  return parseManifest({
    version: "1.0.0",
    description: `Fixture Module ${input.name}.`,
    ...input,
  });
}

function order(modules: readonly ModuleManifest[]): string[] {
  const result = resolve({ modules: modules.map((module) => module.name) }, modules);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.modules.map((entry) => entry.name);
}

function point(name: string) {
  return { name, version: "1.0.0", target: "web", kind: "array", anchor: "items" } as const;
}

function contribution(extensionPoint: string, guard: { when?: string[] } = {}) {
  return {
    op: "addToArray",
    target: "web",
    extensionPoint,
    range: "^1.0.0",
    element: "item",
    ...guard,
  } as const;
}

const declarer = mod({ name: "z", provides: ["web"], extensionPoints: [point("web.items")] });

test("a contributor sorts after the Module declaring the Extension point it addresses", () => {
  const contributor = mod({ name: "a", ops: [contribution("web.items", { when: ["web"] })] });
  expect(order([contributor, declarer])).toEqual(["z", "a"]);
});

test("an inactive Op adds no ordering edge", () => {
  const contributor = mod({ name: "a", ops: [contribution("web.items", { when: ["orm"] })] });
  expect(order([contributor, declarer])).toEqual(["a", "z"]);
});

test("an Op on a point no selected Module declares is ignored", () => {
  const contributor = mod({ name: "a", ops: [contribution("web.items")] });
  expect(order([contributor, mod({ name: "b" })])).toEqual(["a", "b"]);
});

test("a Module contributing to its own Extension point is not a cycle", () => {
  const own = mod({
    name: "a",
    extensionPoints: [point("web.items")],
    ops: [contribution("web.items")],
  });
  expect(order([own])).toEqual(["a"]);
});

test("Ops addressing each other's Extension points are a dependency cycle", () => {
  const alpha = mod({
    name: "alpha",
    extensionPoints: [point("alpha.items")],
    ops: [contribution("beta.items")],
  });
  const beta = mod({
    name: "beta",
    extensionPoints: [point("beta.items")],
    ops: [contribution("alpha.items")],
  });
  const result = resolve({ modules: ["alpha", "beta"] }, [alpha, beta]);
  if (result.ok) throw new Error("expected a failure");
  expect(result.error.code).toBe("dependency_cycle");
  expect(result.error.message).toBe(
    "modules form a dependency cycle: alpha comes after beta comes after alpha.",
  );
  expect(result.error.fix).toBe('remove one of the requires or Ops linking "alpha", "beta".');
});

test.each([[["site", "runner"]], [["runner", "site"]]])(
  "a contribution wins over the requirement that reverses it, listed as %j",
  (listed) => {
    const site = mod({ name: "site", provides: ["web"], ops: [contribution("runner.items")] });
    const runner = mod({
      name: "runner",
      requires: ["web"],
      extensionPoints: [point("runner.items")],
    });
    const pool = listed.map((name) => (name === "site" ? site : runner));
    expect(order(pool)).toEqual(["runner", "site"]);
  },
);

test("a requirement still orders when the reversing Op is inactive", () => {
  const site = mod({
    name: "a",
    provides: ["web"],
    ops: [contribution("runner.items", { when: ["orm"] })],
  });
  const runner = mod({ name: "b", requires: ["web"], extensionPoints: [point("runner.items")] });
  expect(order([runner, site])).toEqual(["a", "b"]);
});

test("a cycle through a third Module is still a dependency cycle", () => {
  const site = mod({ name: "site", provides: ["web"], ops: [contribution("runner.items")] });
  const runner = mod({
    name: "runner",
    requires: ["orm"],
    extensionPoints: [point("runner.items")],
  });
  const orm = mod({ name: "orm", provides: ["orm"], requires: ["web"] });
  const result = resolve({ modules: ["site", "runner", "orm"] }, [site, runner, orm]);
  if (result.ok) throw new Error("expected a failure");
  expect(result.error.code).toBe("dependency_cycle");
});
