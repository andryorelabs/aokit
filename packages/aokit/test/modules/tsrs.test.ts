import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { compileModule } from "@aokit/module";
import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  devDependencies: z.record(z.string(), z.string()).optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

const renovateSchema = z.object({
  packageRules: z.array(
    z.object({
      groupName: z.string().optional(),
      matchPackageNames: z.array(z.string()).optional(),
      matchDepTypes: z.array(z.string()).optional(),
      rangeStrategy: z.string().optional(),
      automerge: z.boolean().optional(),
    }),
  ),
});

const layouts = ["single", "monorepo"] as const;

const webBases = {
  next: ["next"],
  "vite-react": ["vite-react"],
  astro: ["astro"],
  "wxt-web": ["wxt", "wxt-web"],
} as const;

const baseCases = layouts.flatMap((layout) =>
  Object.entries(webBases).map(([base, modules]) => ({ base, layout, modules })),
);

async function build(names: readonly string[], layout: (typeof layouts)[number] = "single") {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

function readPackage(built: Awaited<ReturnType<typeof build>>) {
  return packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
}

function deriveTsrsScript(typecheck: string): string {
  return `${typecheck.replace("node_modules/typescript7/bin/tsc", "tsrs")} --fast`;
}

describe("tsrs", () => {
  test.each(baseCases)(
    "derives typecheck:tsrs from typecheck ($base, $layout)",
    async ({ modules, layout }) => {
      const without = readPackage(await build([...modules, "oxc"], layout)).scripts;
      const scripts = readPackage(await build([...modules, "oxc", "tsrs"], layout)).scripts;
      const typecheck = without?.typecheck ?? "";
      expect(typecheck).toContain("node_modules/typescript7/bin/tsc");
      expect(scripts?.typecheck).toBe(typecheck);
      expect(scripts?.["typecheck:tsrs"]).toBe(deriveTsrsScript(typecheck));
    },
  );

  test.each(layouts)(
    "pins tsrs exactly at the root, where Oxlint finds it (%s)",
    async (layout) => {
      const built = await build(["next", "oxc", "tsrs"], layout);
      expect(readPackage(built).devDependencies?.tsrs).toBe("7.1.0");
      expect(readPackage(built).devDependencies?.["oxlint-tsgolint"]).toBeDefined();
      expect(built.lockfile.deps.tsrs).toMatchObject({ version: "7.1.0", pinned: true });
    },
  );

  test("declares pin group oxc", async () => {
    const { manifest } = await compileModule(
      join(import.meta.dir, "../../../../registry-src/tsrs/module.ts"),
    );
    expect(manifest.deps?.devDependencies?.tsrs).toMatchObject({ pinGroup: "oxc" });
  });

  test("tells knip to keep tsrs", async () => {
    const built = await build(["next", "oxc", "knip", "tsrs"]);
    const knip = z
      .object({ ignoreDependencies: z.array(z.string()) })
      .parse(JSON.parse(String(built.plan.vfs.read("knip.json"))));
    expect(knip.ignoreDependencies).toContain("tsrs");
  });

  test("resolves without renovate", async () => {
    const built = await build(["next", "oxc", "tsrs"]);
    expect(built.plan.vfs.read("renovate.json")).toBeUndefined();
  });

  test("adds one Renovate rule that never automerges tsrs", async () => {
    const built = await build(["next", "oxc", "renovate", "tsrs"]);
    const { packageRules } = renovateSchema.parse(
      JSON.parse(String(built.plan.vfs.read("renovate.json"))),
    );
    const covering = packageRules.filter((rule) => rule.matchPackageNames?.includes("tsrs"));
    expect(covering).toEqual([
      {
        groupName: "oxc",
        matchPackageNames: ["tsrs"],
        rangeStrategy: "pin",
        automerge: false,
      },
    ]);
    const devRule = packageRules.findIndex((rule) => rule.matchDepTypes !== undefined);
    expect(
      packageRules.findIndex((rule) => rule.matchPackageNames?.includes("tsrs")),
    ).toBeGreaterThan(devRule);
  });

  test("says how to roll back in its Region", async () => {
    const agents = String((await build(["next", "oxc", "tsrs"])).plan.vfs.read("AGENTS.md"));
    expect(agents).toContain("aokit:begin tsrs:agents");
    expect(agents).toContain("aokit remove tsrs");
  });

  test.each([
    ["lint", ["next", "tsrs"]],
    ["web", ["oxc", "tsrs"]],
    ["web", ["wxt", "oxc", "tsrs"]],
  ])("fails without %s (%j)", async (capability, modules) => {
    const built = await buildSelection(modules, "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.code).toMatch(/^requirement_(unmet|ambiguous)$/);
    expect(built.error.message).toContain(`requires capability "${capability}"`);
  });
});
