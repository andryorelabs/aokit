import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { compileModule } from "@aokit/module";
import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const modulePath = join(import.meta.dir, "../../../../registry-src/renovate/module.ts");

const renovateConfigSchema = z.object({
  extends: z.array(z.string()),
  rangeStrategy: z.string(),
  minimumReleaseAge: z.string(),
  pinDigests: z.boolean(),
  baseBranchPatterns: z.array(z.string()),
  schedule: z.array(z.string()),
  prHourlyLimit: z.number(),
  prConcurrentLimit: z.number(),
  platformAutomerge: z.boolean(),
  automergeStrategy: z.string(),
  packageRules: z.array(
    z.object({
      groupName: z.string().optional(),
      matchDepNames: z.array(z.string()).optional(),
      matchPackageNames: z.array(z.string()).optional(),
      matchUpdateTypes: z.array(z.string()).optional(),
      allowedVersions: z.string().optional(),
      automerge: z.boolean().optional(),
    }),
  ),
});

async function renderConfig(names: readonly string[], layout: "single" | "monorepo" = "single") {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(built.error.message);
  return renovateConfigSchema.parse(JSON.parse(String(built.plan.vfs.read("renovate.json"))));
}

function frameworkGroups(config: z.infer<typeof renovateConfigSchema>) {
  return config.packageRules
    .map((rule) => rule.groupName)
    .filter((name) => name !== undefined && !["oxc", "typescript7"].includes(name))
    .toSorted((a, b) => String(a).localeCompare(String(b)));
}

describe("renovate", () => {
  test.each(["single", "monorepo"] as const)(
    "writes renovate.json and the agents Region (%s)",
    async (layout) => {
      const built = await buildSelection(["renovate"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const config = renovateConfigSchema.parse(
        JSON.parse(String(built.plan.vfs.read("renovate.json"))),
      );
      expect(config.extends).toEqual(["config:best-practices"]);
      expect(config.rangeStrategy).toBe("bump");
      expect(config.minimumReleaseAge).toBe("3 days");
      expect(config.pinDigests).toBe(true);
      expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## renovate");
    },
  );

  test.each([
    ["the default", {}, "main"],
    ["trunk develop", { renovate: { trunk: "develop" } }, "develop"],
  ])("targets the trunk with %s", async (_label, answers, branch) => {
    const built = await buildSelection(["renovate"], "single", answers);
    if (!built.ok) throw new Error(built.error.message);
    const config = renovateConfigSchema.parse(
      JSON.parse(String(built.plan.vfs.read("renovate.json"))),
    );
    expect(config.baseBranchPatterns).toEqual([branch]);
  });

  test("caps a Monday batch and squash automerges without platform automerge", async () => {
    const config = await renderConfig(["renovate"]);
    expect(config.schedule).toEqual(["* 0-3 * * 1"]);
    expect(config.prHourlyLimit).toBe(2);
    expect(config.prConcurrentLimit).toBe(10);
    expect(config.platformAutomerge).toBe(false);
    expect(config.automergeStrategy).toBe("squash");
  });

  test("keeps typescript below 7 and leaves the aliased compiler updatable", async () => {
    const { packageRules } = await renderConfig(["renovate"]);
    const ceilings = packageRules.filter((rule) => rule.allowedVersions === "<7");
    expect(ceilings.map((rule) => rule.matchDepNames)).toEqual([["typescript"]]);
    const compiler = packageRules.filter((rule) => rule.matchDepNames?.includes("typescript7"));
    expect(compiler.map((rule) => rule.allowedVersions)).toEqual(["!/-dev\\./"]);
  });

  test.each([
    ["no framework", [], []],
    ["next", ["next"], ["next"]],
    ["prisma", ["prisma"], ["prisma"]],
    ["vitest", ["vitest"], ["vitest"]],
    ["playwright", ["next", "playwright"], ["next", "playwright"]],
  ])("groups only what is selected with %s", async (_label, modules, groups) => {
    const config = await renderConfig(["renovate", ...modules]);
    expect(frameworkGroups(config)).toEqual(groups);
  });

  test("never automerges a major update, with every group contributed", async () => {
    const { packageRules } = await renderConfig([
      "renovate",
      "next",
      "prisma",
      "vitest",
      "playwright",
    ]);
    const majorRule = packageRules.findIndex(
      (rule) => rule.matchUpdateTypes?.join() === "major" && rule.automerge === false,
    );
    expect(majorRule).toBeGreaterThanOrEqual(0);
    expect(packageRules.slice(majorRule + 1).filter((rule) => rule.automerge === true)).toEqual([]);
  });

  test("declares the renovate.rules@1 Extension point", async () => {
    const { manifest } = await compileModule(modulePath);
    expect(manifest.extensionPoints).toEqual([
      {
        name: "renovate.rules",
        version: "1.0.0",
        target: "root",
        kind: "json",
        anchor: "/packageRules",
        file: "renovate.json",
      },
    ]);
  });
});
