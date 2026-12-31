import { describe, expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import triggerSource from "../../../../registry-src/trigger-dev/module.ts";
import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const trigger = parseManifest(triggerSource);

const layouts = ["single", "monorepo"] as const;

const jobsDirectory = { single: "", monorepo: "packages/jobs/" } as const;

const combinations = layouts.flatMap((layout) =>
  [false, true].flatMap((prisma) => [false, true].map((dotenvx) => ({ layout, prisma, dotenvx }))),
);

async function build(layout: "single" | "monorepo", names: readonly string[] = ["trigger-dev"]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

function parseJson(vfs: { read(path: string): string | Uint8Array | undefined }, path: string) {
  return packageSchema.parse(JSON.parse(String(vfs.read(path))));
}

describe("trigger-dev", () => {
  test("single writes the config and sample task at the root", async () => {
    const vfs = await build("single");
    expect(String(vfs.read("trigger.config.ts"))).toContain("src/trigger");
    expect(String(vfs.read("src/trigger/hello-world.ts"))).toContain("hello-world");
    expect(vfs.has(".claude/skills/trigger-dev/SKILL.md")).toBe(true);
    expect(String(vfs.read(".env"))).toContain("TRIGGER_SECRET_KEY=");
    const manifest = parseJson(vfs, "package.json");
    expect(manifest.dependencies).toMatchObject({ "@trigger.dev/sdk": "^4.9.10" });
    expect(manifest.devDependencies).toMatchObject({
      "@trigger.dev/build": "^4.9.10",
      "trigger.dev": "^4.9.10",
    });
    expect(manifest.scripts?.["jobs:dev"]).toBe("bun run --cwd . trigger dev");
  });

  test("monorepo lands the files and dependencies under packages/jobs", async () => {
    const vfs = await build("monorepo");
    expect(vfs.has("packages/jobs/trigger.config.ts")).toBe(true);
    expect(vfs.has("packages/jobs/src/trigger/hello-world.ts")).toBe(true);
    expect(vfs.has("trigger.config.ts")).toBe(false);
    expect(String(vfs.read("packages/jobs/.env"))).toContain("TRIGGER_SECRET_KEY=");
    const jobs = parseJson(vfs, "packages/jobs/package.json");
    expect(jobs.dependencies).toMatchObject({ "@trigger.dev/sdk": "catalog:" });
    expect(jobs.devDependencies).toMatchObject({
      "@trigger.dev/build": "catalog:",
      "trigger.dev": "catalog:",
    });
    expect(parseJson(vfs, "package.json").scripts).toMatchObject({
      "jobs:dev": "bun run --cwd packages/jobs trigger dev",
    });
  });

  test.each(combinations)(
    "configures retries, Prisma and env loading ($layout, prisma $prisma, dotenvx $dotenvx)",
    async ({ layout, prisma, dotenvx }) => {
      const names = ["trigger-dev", ...(prisma ? ["prisma"] : []), ...(dotenvx ? ["dotenvx"] : [])];
      const vfs = await build(layout, names);
      const directory = jobsDirectory[layout];

      const config = String(vfs.read(`${directory}trigger.config.ts`));
      expect(config).toContain('runtime: "node-24"');
      expect(config).toContain("maxAttempts: 3");
      expect(config).toContain("factor: 2");
      expect(config).toContain("minTimeoutInMs: 1000");
      expect(config).toContain("maxTimeoutInMs: 30_000");
      expect(config).toContain("randomize: true");
      expect(config).toContain('import type { BuildExtension } from "@trigger.dev/build";');
      expect(config).toContain("extensions: buildExtensions");

      const initPath = `${directory}src/trigger/init.ts`;
      if (prisma) {
        expect(config).toContain(
          'import { prismaExtension } from "@trigger.dev/build/extensions/prisma";',
        );
        expect(config).toContain('prismaExtension({ mode: "modern" })');
        const init = String(vfs.read(initPath));
        const specifier = layout === "single" ? "../db/database-core" : "../../../db/database-core";
        expect(init).toContain(`import { prisma } from "${specifier}";`);
        expect(init).toContain('tasks.onWait("db", () => prisma.$disconnect())');
      } else {
        expect(config).toContain("const buildExtensions: BuildExtension[] = [];");
        expect(config).not.toContain("prisma");
        expect(vfs.has(initPath)).toBe(false);
      }

      const scripts = parseJson(vfs, "package.json").scripts ?? {};
      const cwd = layout === "single" ? "." : "packages/jobs";
      for (const command of ["dev", "deploy"]) {
        expect(scripts[`jobs:${command}`]).toBe(
          dotenvx
            ? `bun run env:run bun run --cwd ${cwd} trigger ${command} --env-file .env.trigger-empty`
            : `bun run --cwd ${cwd} trigger ${command}`,
        );
      }
      expect(vfs.has(`${directory}.env.trigger-empty`)).toBe(dotenvx);
      if (dotenvx) expect(String(vfs.read(`${directory}.env.trigger-empty`)).trim()).toBe("");

      expect(String(vfs.read("AGENTS.md")).includes("DATABASE_POOL_MAX")).toBe(prisma);
    },
  );

  test("the skill tells workers to use a small pool", async () => {
    const skill = String((await build("single")).read(".claude/skills/trigger-dev/SKILL.md"));
    expect(skill).toContain("DATABASE_POOL_MAX");
  });

  test("declares the build extensions Extension point", () => {
    expect(trigger.extensionPoints).toEqual([
      {
        name: "jobs.build-extensions",
        version: "1.0.0",
        target: "jobs",
        kind: "array",
        anchor: "buildExtensions",
        file: "trigger.config.ts",
      },
    ]);
  });

  test.each(layouts)(
    "routes TRIGGER_SECRET_KEY into the t3-env schema when selected (%s)",
    async (layout) => {
      const vfs = await build(layout, ["t3-env", "trigger-dev"]);
      const path = layout === "single" ? "src/env.ts" : "packages/config/src/env.ts";
      expect(String(vfs.read(path))).toContain("TRIGGER_SECRET_KEY: z.string().min(1)");
    },
  );

  test("appends the agents Region", async () => {
    expect(String((await build("single")).read("AGENTS.md"))).toContain(
      "aokit:begin trigger-dev:agents",
    );
  });

  test.each([
    ["single", "./node_modules/trigger.dev/skills/"],
    ["monorepo", "packages/jobs/node_modules/trigger.dev/skills/"],
  ] as const)("says to read the shipped skills before writing code (%s)", async (layout, path) => {
    expect(String((await build(layout)).read("AGENTS.md"))).toContain(
      `Before writing Trigger.dev code, read \`${path}\`.`,
    );
  });

  test("provides jobs and declares no requirements", () => {
    expect(trigger.provides.map((entry) => entry.capability)).toEqual(["jobs"]);
    expect(trigger.requires).toEqual([]);
  });
});
