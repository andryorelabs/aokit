import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import nextSource from "../../../../registry-src/next/module.ts";
import { buildSelection } from "./support/index.ts";

const next = parseManifest(nextSource);

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  workspaces: z.array(z.string()).optional(),
});

async function build(layout: "single" | "monorepo", names: readonly string[] = ["next"]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

function manifestAt(vfs: { read(path: string): string | Uint8Array | undefined }, path: string) {
  return packageSchema.parse(JSON.parse(String(vfs.read(path))));
}

describe("next", () => {
  test("single writes the App Router base with scripts and dependencies", async () => {
    const { plan } = await build("single");
    expect(plan.vfs.paths()).toEqual([
      ".claude/skills/next/SKILL.md",
      ".gitignore",
      "AGENTS.md",
      "CLAUDE.md",
      "next.config.ts",
      "package.json",
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/css.d.ts",
      "src/providers.tsx",
      "src/proxy.ts",
      "src/styles.ts",
      "tsconfig.json",
    ]);
    const manifest = manifestAt(plan.vfs, "package.json");
    expect(manifest.scripts).toMatchObject({
      build: "bun run --cwd . next build",
      dev: "bun run --cwd . next dev",
      start: "bun run --cwd . next start",
      typecheck: "bun run --cwd . node_modules/typescript7/bin/tsc --noEmit",
    });
    expect(manifest.dependencies).toMatchObject({
      next: "^16.4.5",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    });
    expect(manifest.devDependencies).toMatchObject({
      "babel-plugin-react-compiler": "^1.0.0",
    });
  });

  test("monorepo puts the web files and dependencies in the web package", async () => {
    const { plan } = await build("monorepo");
    expect(plan.vfs.has("apps/web/next.config.ts")).toBe(true);
    expect(plan.vfs.has("apps/web/src/proxy.ts")).toBe(true);
    expect(plan.vfs.has("apps/web/src/app/layout.tsx")).toBe(true);
    expect(plan.vfs.has("src/proxy.ts")).toBe(false);
    expect(manifestAt(plan.vfs, "package.json")).toMatchObject({
      scripts: { dev: "bun run --cwd apps/web next dev" },
      workspaces: ["apps/web"],
    });
    expect(manifestAt(plan.vfs, "apps/web/package.json")).toMatchObject({
      dependencies: { next: "catalog:" },
      devDependencies: { "babel-plugin-react-compiler": "catalog:" },
    });
  });

  test.each(["single", "monorepo"] as const)(
    "React Compiler is on and the layout imports the styles entry (%s)",
    async (layout) => {
      const { plan } = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      expect(String(plan.vfs.read(`${directory}next.config.ts`))).toContain("reactCompiler: true");
      expect(String(plan.vfs.read(`${directory}src/app/layout.tsx`))).toContain(
        'import "../styles";',
      );
      expect(plan.vfs.has(`${directory}src/styles.ts`)).toBe(true);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "tailwind4 registers its stylesheet in src/styles.ts (%s)",
    async (layout) => {
      const { plan } = await build(layout, ["next", "tailwind4"]);
      const directory = layout === "single" ? "" : "apps/web/";
      expect(String(plan.vfs.read(`${directory}src/styles.ts`))).toContain(
        'import "./styles.css";',
      );
      expect(plan.vfs.has(`${directory}postcss.config.mjs`)).toBe(true);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "the layout suppresses the hydration warning on <html> (%s)",
    async (layout) => {
      const { plan } = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      expect(String(plan.vfs.read(`${directory}src/app/layout.tsx`))).toContain(
        '<html lang="en" suppressHydrationWarning>',
      );
    },
  );

  test("declares both TypeScript packages and pins typescript7", async () => {
    const single = await build("single");
    expect(manifestAt(single.plan.vfs, "package.json").devDependencies).toMatchObject({
      typescript: "npm:@typescript/typescript6@6.0.2",
      typescript7: "npm:typescript@7.1.0-beta",
    });
    expect(single.lockfile.deps.typescript7).toMatchObject({ pinned: true });

    const monorepo = await build("monorepo");
    expect(manifestAt(monorepo.plan.vfs, "apps/web/package.json").devDependencies).toMatchObject({
      typescript: "npm:@typescript/typescript6@6.0.2",
      typescript7: "catalog:",
    });
    expect(JSON.parse(String(monorepo.plan.vfs.read("package.json")))).toMatchObject({
      catalog: { typescript7: "npm:typescript@7.1.0-beta" },
    });
    expect(manifestAt(monorepo.plan.vfs, "package.json").scripts).toMatchObject({
      typecheck: "bun run --cwd apps/web node_modules/typescript7/bin/tsc --noEmit",
    });
  });

  test.each([
    ["single", "bun-test", 'from "bun:test"'],
    ["monorepo", "bun-test", 'from "bun:test"'],
    ["single", "vitest", 'from "vitest"'],
    ["monorepo", "vitest", 'from "vitest"'],
  ] as const)("writes one version test on %s with %s", async (layout, runner, source) => {
    const { plan } = await build(layout, ["next", runner]);
    expect(String(plan.vfs.read("tests/next-typescript.test.ts"))).toContain(source);
  });

  test.each(["single", "monorepo"] as const)(
    "writes no version test without a test runner (%s)",
    async (layout) => {
      const { plan } = await build(layout);
      expect(plan.vfs.paths().filter((path) => path.includes(".test."))).toEqual([]);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "tells knip to keep typescript7 (%s)",
    async (layout) => {
      const { plan } = await build(layout, ["next", "oxc", "knip"]);
      expect(JSON.parse(String(plan.vfs.read("knip.json")))).toMatchObject({
        ignoreDependencies: ["typescript7"],
      });
    },
  );

  test("appends the agents Region and a .gitignore Region", async () => {
    const { plan } = await build("single");
    expect(String(plan.vfs.read("AGENTS.md"))).toContain("aokit:begin next:agents");
    const ignore = String(plan.vfs.read(".gitignore"));
    expect(ignore).toContain("# aokit:begin next:next");
    expect(ignore).toContain(".next");
    expect(ignore).not.toContain("<!--");
  });

  test("ships a Skill with valid frontmatter", async () => {
    const { plan } = await build("single");
    expect(String(plan.vfs.read(".claude/skills/next/SKILL.md"))).toMatch(
      /^---\nname: next\ndescription: \S.*\n---\n/u,
    );
  });

  test("provides the web capabilities and declares the Extension points", () => {
    expect(next.provides.map((entry) => entry.capability)).toEqual([
      "web",
      "web:ssr",
      "web:react",
      "web:app-router",
    ]);
    expect(next.extensionPoints.map((point) => `${point.name}@${point.version}`)).toEqual([
      "web.providers@1.0.0",
      "web.styles@1.0.0",
      "next.config@1.0.0",
      "next.plugins@1.0.0",
    ]);
  });

  test("conflicts with another web base", async () => {
    const built = await buildSelection(["next", "vite-react"], "single");
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.error.message).toContain("next");
      expect(built.error.message).toContain("vite-react");
    }
  });
});

describe("next version test in a scratch render", () => {
  let projectDirectory: string;

  beforeAll(async () => {
    const { plan } = await build("single", ["next", "bun-test"]);
    projectDirectory = await mkdtemp(join(tmpdir(), "aokit-next-typescript-"));
    await Promise.all(
      plan.vfs.paths().map(async (path) => {
        const target = join(projectDirectory, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, plan.vfs.read(path) ?? "");
      }),
    );
    await symlink(
      join(repositoryRoot, "node_modules"),
      join(projectDirectory, "node_modules"),
      "dir",
    );
  });

  afterAll(async () => {
    await rm(projectDirectory, { recursive: true, force: true });
  });

  test("the bun version test passes", async () => {
    const run = Bun.spawn([process.execPath, "test", "./tests/next-typescript.test.ts"], {
      cwd: projectDirectory,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [standardError, exitCode] = await Promise.all([
      new Response(run.stderr).text(),
      run.exited,
    ]);
    expect(standardError).toContain("1 pass");
    expect(exitCode).toBe(0);
  }, 60_000);
});
