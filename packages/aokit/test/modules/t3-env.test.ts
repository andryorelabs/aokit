import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import t3Env from "../../../../registry-src/t3-env/module.ts";
import { type EngineContext, type EngineModule, buildPlan } from "../../src/engine/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

const t3EnvModule: EngineModule = {
  manifest: parseManifest(t3Env),
  readFile: (from) =>
    readFileSync(
      join(import.meta.dir, "..", "..", "..", "..", "registry-src", "t3-env", from),
      "utf8",
    ),
};

const databaseModule: EngineModule = {
  manifest: parseManifest({
    name: "database",
    version: "1.0.0",
    description: "Fixture Module.",
    env: [
      {
        key: "DATABASE_URL",
        scope: "root",
        schema: "z.url()",
        example: "postgres://localhost/app",
      },
      { key: "PUBLIC_API_URL", scope: "root", schema: "z.url()", visibility: "client" },
    ],
  }),
  readFile: () => "",
};

const packageSchema = z.object({ dependencies: z.record(z.string(), z.string()) });

test.each([
  ["single", "src/env.ts", "package.json"],
  ["monorepo", "packages/config/src/env.ts", "package.json"],
] as const)("t3-env writes env.ts in the config Target (%s)", async (layout, envPath, manifest) => {
  const built = await buildSelection(["t3-env"], layout);
  if (!built.ok) throw new Error(built.error.message);
  const text = String(built.plan.vfs.read(envPath));
  expect(text).toContain("const server = {};");
  expect(text).toContain("const client = {};");
  const parsed = packageSchema.parse(JSON.parse(String(built.plan.vfs.read(manifest))));
  expect(parsed.dependencies["@t3-oss/env-core"]).toBe("^0.13.11");
  expect(parsed.dependencies.zod).toBe("^4.6.7");
});

test("t3-env appends its agents Region", async () => {
  const built = await buildSelection(["t3-env"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin t3-env:agents");
  expect(agents).toContain("## t3-env");
});

test.each([
  ["single", "src/env.ts"],
  ["monorepo", "packages/config/src/env.ts"],
] as const)(
  "env.ts validates a server var another Module contributes (%s)",
  async (layout, envPath) => {
    const plan = await buildPlan({
      modules: [databaseModule, t3EnvModule],
      layout,
      answers: {},
      catalog: draftCatalog(),
      context,
    });
    const text = String(plan.vfs.read(envPath));
    expect(text).toContain("const server = { DATABASE_URL: z.url() };");
    expect(text).toContain("const client = { PUBLIC_API_URL: z.url() };");
  },
);

test("without t3-env the contributed schema is skipped and no env.ts is written", async () => {
  const plan = await buildPlan({
    modules: [databaseModule],
    layout: "single",
    answers: {},
    catalog: draftCatalog(),
    context,
  });
  expect(plan.vfs.has("src/env.ts")).toBe(false);
});

const variants = [
  {
    base: ["next"],
    source: "@t3-oss/env-nextjs",
    prefix: "NEXT_PUBLIC_",
    accessor: "process.env",
  },
  {
    base: ["vite-react"],
    source: "@t3-oss/env-core",
    prefix: "VITE_",
    accessor: "import.meta.env",
  },
  {
    base: ["astro"],
    source: "@t3-oss/env-core",
    prefix: "PUBLIC_",
    accessor: "import.meta.env",
  },
  { base: [], source: "@t3-oss/env-core", prefix: undefined, accessor: "process.env" },
] as const;

const layouts = [
  { layout: "single", envPath: "src/env.ts" },
  { layout: "monorepo", envPath: "packages/config/src/env.ts" },
] as const;

const dependencySchema = z.object({ dependencies: z.record(z.string(), z.string()) });

function assertVariant(
  vfs: { paths(): readonly string[]; read(path: string): unknown },
  envPath: string,
  variant: { source: string; prefix: string | undefined; accessor: string },
) {
  expect(vfs.paths().filter((path) => path.endsWith("/env.ts"))).toEqual([envPath]);
  const text = String(vfs.read(envPath));
  expect(text).toContain(`from "${variant.source}"`);
  if (variant.source === "@t3-oss/env-core") {
    if (variant.prefix === undefined) expect(text).not.toContain("clientPrefix");
    else expect(text).toContain(`clientPrefix: "${variant.prefix}"`);
  }
  expect(text).toContain("emptyStringAsUndefined: true");
  expect(text).toContain(`skipValidation: Boolean(${variant.accessor}.SKIP_ENV_VALIDATION)`);
  const { dependencies } = dependencySchema.parse(JSON.parse(String(vfs.read("package.json"))));
  expect(Object.keys(dependencies).filter((name) => name.startsWith("@t3-oss/"))).toEqual([
    variant.source,
  ]);
  const agents = String(vfs.read("AGENTS.md"));
  expect(agents).toContain("env.runtime");
}

describe.each(layouts)("t3-env variants ($layout)", ({ layout, envPath }) => {
  test.each(variants)("base $base", async (variant) => {
    const built = await buildSelection([...variant.base, "t3-env", "resend"], layout);
    if (!built.ok) throw new Error(built.error.message);
    assertVariant(built.plan.vfs, envPath, variant);
    expect(String(built.plan.vfs.read(envPath))).toContain(
      `RESEND_API_KEY: ${variant.accessor}.RESEND_API_KEY`,
    );
  });

  test("the extension web base uses the Vite file", async () => {
    const extension: EngineModule = {
      manifest: parseManifest({
        name: "extension-base",
        version: "1.0.0",
        description: "Fixture Module.",
        provides: ["web", "web:extension"].map((capability) => ({
          capability,
          cardinality: { max: 1 },
        })),
      }),
      readFile: () => "",
    };
    const plan = await buildPlan({
      modules: [extension, databaseModule, t3EnvModule],
      layout,
      answers: {},
      catalog: draftCatalog(),
      context,
    });
    const text = String(plan.vfs.read(envPath));
    expect(text).toContain('clientPrefix: "VITE_"');
    expect(text).toContain("DATABASE_URL: import.meta.env.DATABASE_URL");
  });
});

const compiler = join(import.meta.dir, "../../../../node_modules/typescript7/bin/tsc");

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
});

async function run(
  directory: string,
  args: readonly string[],
  env: Record<string, string> = {},
): Promise<{ exitCode: number; output: string }> {
  const child = Bun.spawn([process.execPath, "--no-env-file", ...args], {
    cwd: directory,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

async function writeAt(directory: string, path: string, content: string | Uint8Array) {
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
}

async function renderInstalled(names: readonly string[]): Promise<string> {
  const built = await buildSelection(names, "monorepo");
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  const directory = await mkdtemp(join(tmpdir(), "aokit-t3-env-"));
  directories.push(directory);
  await Promise.all(
    built.plan.vfs.paths().map((path) => writeAt(directory, path, built.plan.vfs.read(path) ?? "")),
  );
  const installed = await run(directory, ["install"]);
  if (installed.exitCode !== 0) throw new Error(installed.output);
  return directory;
}

async function typecheck(directory: string, project: string, types: readonly string[]) {
  await writeAt(
    directory,
    `${project}/tsconfig.check.json`,
    JSON.stringify({
      compilerOptions: {
        target: "esnext",
        module: "preserve",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types,
      },
      files: [join(directory, "packages/config/src/env.ts")],
    }),
  );
  return run(join(directory, project), [compiler, "-p", "tsconfig.check.json"]);
}

test("the import.meta.env variant typechecks with and without bundler or Bun types", async () => {
  const directory = await renderInstalled(["vite-react", "t3-env", "resend", "bun-test"]);
  const alone = await typecheck(directory, "packages/config", []);
  expect(alone).toEqual({ exitCode: 0, output: "" });
  expect(await typecheck(directory, "apps/web", ["vite/client"])).toEqual({
    exitCode: 0,
    output: "",
  });
  expect(await typecheck(directory, ".", ["bun"])).toEqual({ exitCode: 0, output: "" });
}, 120_000);

test("the generated .env validates and SKIP_ENV_VALIDATION skips an invalid variable", async () => {
  const directory = await renderInstalled(["t3-env", "resend", "bun-test"]);
  const script = "packages/config/src/env.ts";
  expect(await typecheck(directory, "packages/config", ["bun"])).toEqual({
    exitCode: 0,
    output: "",
  });
  expect(await run(directory, ["--env-file=.env", script])).toEqual({ exitCode: 0, output: "" });
  const invalid = { EMAIL_TRANSPORT: "smtp" };
  expect((await run(directory, [script], invalid)).exitCode).not.toBe(0);
  expect(await run(directory, [script], { ...invalid, SKIP_ENV_VALIDATION: "1" })).toEqual({
    exitCode: 0,
    output: "",
  });
}, 120_000);
