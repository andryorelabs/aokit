import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import {
  checkDrift,
  type DriftTools,
} from "../../../../registry-src/prisma/files/scripts/drift-check.ts";
import prisma from "../../../../registry-src/prisma/module.ts";
import t3Env from "../../../../registry-src/t3-env/module.ts";
import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { type CommandContext, runCommand } from "../../src/cli/command.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { updateCommand } from "../../src/cli/commands/update.ts";
import { cliVersion } from "../../src/cli/version.ts";
import { type EngineContext, type EngineModule, buildPlan } from "../../src/engine/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

function sourceModule(name: string, module: unknown): EngineModule {
  return {
    manifest: parseManifest(module),
    readFile: (from) =>
      readFileSync(
        join(import.meta.dir, "..", "..", "..", "..", "registry-src", name, from),
        "utf8",
      ),
  };
}

const repoRoot = join(import.meta.dir, "..", "..", "..", "..");

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
}, 120_000);

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-prisma-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function writeFiles(directory: string, files: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      const destination = join(directory, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, content);
    }),
  );
}

/** Runs a command without the database variables of the calling shell. */
async function run(
  directory: string,
  command: readonly string[],
  env: Record<string, string> = {},
) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("DATABASE_")),
  );
  const child = Bun.spawn([...command], {
    cwd: directory,
    env: { ...inherited, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

test.each([
  ["single", "src/db"],
  ["monorepo", "packages/db"],
] as const)(
  "prisma writes the schema, config and database files in the db Target (%s)",
  async (layout, dbPath) => {
    const built = await buildSelection(["prisma"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const schema = String(vfs.read(`${dbPath}/prisma/schema.prisma`));
    expect(schema).toContain('provider = "prisma-client"');
    expect(schema).toContain('provider = "postgresql"');
    const config = String(vfs.read(`${dbPath}/prisma.config.ts`));
    expect(config).toContain("url: process.env.DATABASE_URL");
    expect(config).toContain('path: "prisma/migrations"');
    expect(String(vfs.read(`${dbPath}/database-core.ts`))).not.toContain("server-only");
    expect(String(vfs.read(`${dbPath}/database.ts`))).toContain('import "server-only";');
    expect(String(vfs.read(`${dbPath}/database-types.ts`))).toBe(
      'export * from "./generated/browser";\n',
    );
    expect(String(vfs.read(".gitignore"))).toContain(`\n${dbPath}/generated/\n`);
    expect(String(vfs.read(".env"))).toContain("DATABASE_URL=");
    expect(String(vfs.read(".env"))).toContain("DATABASE_POOL_MAX=10");
    expect(String(vfs.read(".claude/skills/prisma/SKILL.md"))).toContain("name: prisma");
  },
);

test.each([
  ["single", "package.json"],
  ["monorepo", "packages/db/package.json"],
] as const)(
  "prisma pins its Toolchain group and places dependencies (%s)",
  async (layout, manifestPath) => {
    const exact = layout === "single";
    const built = await buildSelection(["prisma"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read(manifestPath))));
    expect(manifest.dependencies["@prisma/client"]).toBe(exact ? "7.10.1" : "catalog:");
    expect(manifest.dependencies["@prisma/adapter-pg"]).toBe(exact ? "7.10.1" : "catalog:");
    expect(manifest.dependencies.pg).toBe(exact ? "^8.23.1" : "catalog:");
    expect(manifest.dependencies.prisma).toBe(exact ? "7.10.1" : "catalog:");
    expect(manifest.dependencies["server-only"]).toBe(exact ? "^0.0.1" : "catalog:");
    expect(manifest.devDependencies.prisma).toBeUndefined();
  },
);

test("prisma declares the db.schema region Extension point and provides orm", () => {
  const manifest = parseManifest(prisma);
  expect(manifest.provides.map((entry) => entry.capability)).toEqual(["orm", "orm:prisma"]);
  expect(manifest.requires).toEqual([]);
  expect(manifest.extensionPoints).toContainEqual({
    name: "db.schema",
    version: "1.0.0",
    target: "db",
    kind: "region",
    anchor: "schema",
    file: "prisma/schema.prisma",
  });
});

test("prisma appends its agents Region", async () => {
  const built = await buildSelection(["prisma"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin prisma:agents");
  expect(agents).toContain("## prisma");
});

test("prisma works without postgres-compose", async () => {
  const built = await buildSelection(["prisma"], "single");
  expect(built.ok).toBe(true);
});

test.each([
  ["single", "src/env.ts"],
  ["monorepo", "packages/config/src/env.ts"],
] as const)("prisma routes its variables to t3-env when selected (%s)", async (layout, envPath) => {
  const plan = await buildPlan({
    modules: [sourceModule("prisma", prisma), sourceModule("t3-env", t3Env)],
    layout,
    answers: {},
    catalog: draftCatalog(),
    context,
  });
  const env = String(plan.vfs.read(envPath));
  expect(env).toContain("DATABASE_URL: z.url()");
  expect(env).toContain("DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10)");
});

test.each([
  ["single", "src/db", []],
  ["monorepo", "packages/db", []],
  ["single", "src/db", ["dotenvx"]],
  ["monorepo", "packages/db", ["dotenvx"]],
] as const)(
  "prisma scripts run in the db Target, through env:run when env is encrypted (%s, %s, %j)",
  async (layout, dbPath, extra) => {
    const built = await buildSelection(["prisma", ...extra], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { scripts } = z
      .object({ scripts: z.record(z.string(), z.string()) })
      .parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    const prefix = `bun run --cwd ${dbPath} prisma`;
    const envRun = extra.length === 0 ? "" : "bun run env:run ";
    expect(scripts).toMatchObject({
      postinstall: "bun run db:generate",
      "db:generate": `${prefix} generate --config prisma.config.ts`,
      "db:migrate": `${envRun}${prefix} migrate dev --config prisma.config.ts`,
      "db:deploy": `${envRun}${prefix} migrate deploy --config prisma.config.ts`,
      "db:drift": `${envRun}bun run ${dbPath}/scripts/drift.ts`,
    });
  },
);

test.each([
  ["single", "next.config.ts"],
  ["monorepo", "apps/web/next.config.ts"],
] as const)("prisma is transpiled only by Next (%s)", async (layout, configPath) => {
  const withNext = await buildSelection(["next", "prisma"], layout);
  if (!withNext.ok) throw new Error(withNext.error.message);
  expect(String(withNext.plan.vfs.read(configPath))).toContain(
    'transpilePackages: string[] = ["@prisma/client", "@prisma/adapter-pg", "pg"];',
  );

  const withVite = await buildSelection(["vite-react", "prisma"], layout);
  if (!withVite.ok) throw new Error(withVite.error.message);
  const { vfs } = withVite.plan;
  expect(vfs.paths().filter((path) => String(vfs.read(path)).includes("transpile"))).toEqual([]);
});

/** Writes the rendered database files next to stand-ins for the driver adapter and the client. */
async function databaseWithStubs(): Promise<string> {
  const built = await buildSelection(["prisma"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const directory = await temporaryDirectory();
  await writeFiles(directory, {
    "client.ts": String(vfs.read("src/db/client.ts")),
    "database-core.ts": String(vfs.read("src/db/database-core.ts")),
    "generated/client.ts":
      "export class PrismaClient { constructor(readonly options: { adapter: { config: object } }) {} }\n",
    "node_modules/@prisma/adapter-pg/index.ts":
      "export class PrismaPg { constructor(readonly config: object) {} }\n",
    "print.ts": `import { createPrismaClient } from "./client";
import * as core from "./database-core";

const configs = [core.prisma, createPrismaClient("one"), core.createPrismaClient("two", { max: 3 })];
console.log(JSON.stringify(configs.map((client) => client.options.adapter.config)));
`,
  });
  return directory;
}

test.each([
  [{}, 10],
  [{ DATABASE_POOL_MAX: "" }, 10],
  [{ DATABASE_POOL_MAX: "4" }, 4],
] as const)("the pool cap comes from DATABASE_POOL_MAX (%j)", async (env, max) => {
  const directory = await databaseWithStubs();
  const printed = await run(directory, [process.execPath, "print.ts"], {
    DATABASE_URL: "shared",
    ...env,
  });
  expect(printed.stderr).toBe("");
  expect(JSON.parse(printed.stdout)).toEqual([
    { connectionString: "shared", max },
    { connectionString: "one", max },
    { connectionString: "two", max: 3 },
  ]);
});

test.each(["0", "-1", "2.5", "many"])("DATABASE_POOL_MAX=%s is rejected", async (value) => {
  const directory = await databaseWithStubs();
  const printed = await run(directory, [process.execPath, "print.ts"], {
    DATABASE_POOL_MAX: value,
  });
  expect(printed.exitCode).not.toBe(0);
  expect(printed.stderr).toContain("DATABASE_POOL_MAX must be a positive integer.");
});

/** Tools whose diff answers `exitCode`, recording each diff and report. */
function driftTools(exitCode: number, hasMigrations = true) {
  const calls: unknown[] = [];
  const messages: string[] = [];
  const tools: DriftTools = {
    hasMigrations: () => hasMigrations,
    diff: (from, shadowDatabaseUrl) => {
      calls.push([from[0], shadowDatabaseUrl]);
      return exitCode;
    },
    withTemporaryDatabase: (replay) => Promise.resolve(replay("temporary")),
    report: (message) => messages.push(message),
  };
  return { tools, calls, messages };
}

test.each([
  ["", true, ["--from-migrations", "temporary"]],
  ["configured", true, ["--from-migrations", "configured"]],
  ["", false, ["--from-empty", undefined]],
] as const)(
  "db:drift picks its source and shadow database (%j, migrations: %j)",
  async (shadowDatabaseUrl, hasMigrations, call) => {
    const { tools, calls, messages } = driftTools(0, hasMigrations);
    expect(await checkDrift(tools, shadowDatabaseUrl)).toBe(0);
    expect(calls).toEqual([call]);
    expect(messages).toEqual([]);
  },
);

test("db:drift fails on a difference and says how to fix it", async () => {
  const { tools, messages } = driftTools(2);
  expect(await checkDrift(tools)).toBe(1);
  expect(messages.join("\n")).toContain("bun run db:migrate");
});

test("db:drift passes on a Prisma error as a failure without calling it drift", async () => {
  const { tools, messages } = driftTools(1);
  expect(await checkDrift(tools)).toBe(1);
  expect(messages).toEqual([]);
});

/** Runs the rendered drift script with a root `.env` and stand-ins for `pg` and the Prisma CLI. */
async function runDrift(diffExitCode: number, databaseUrl: string) {
  const built = await buildSelection(["prisma"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const directory = await temporaryDirectory();
  await writeFiles(directory, {
    "src/db/scripts/drift.ts": String(vfs.read("src/db/scripts/drift.ts")),
    "src/db/scripts/drift-check.ts": String(vfs.read("src/db/scripts/drift-check.ts")),
    ".env": `DATABASE_URL=${databaseUrl}\n`,
    "src/db/prisma/migrations/migration_lock.toml": "",
    "package.json": JSON.stringify({ scripts: { prisma: "bun prisma.ts" } }),
    "prisma.ts": `console.log("diff", new URL(process.env.SHADOW_DATABASE_URL).pathname.slice(0, 13));
process.exit(${diffExitCode});
`,
    "node_modules/pg/index.ts": `export class Client {
  constructor(readonly config: { connectionString: string }) {}
  async connect() {
    if (this.config.connectionString.includes(":1/")) {
      throw Object.assign(new Error(this.config.connectionString), { code: "ECONNREFUSED" });
    }
  }
  async query(statement: string) {
    console.log(statement.replace(/[0-9a-f]{32}/, "ID"));
  }
  async end() {
    console.log("end");
  }
}
`,
  });
  return run(directory, [process.execPath, "src/db/scripts/drift.ts"]);
}

test.each([0, 2])(
  "the drift script drops its temporary database (diff exits with %i)",
  async (diffExitCode) => {
    const { stdout, stderr, exitCode } = await runDrift(
      diffExitCode,
      "postgresql://u:s3cret@localhost:5432/app",
    );
    expect(exitCode).toBe(diffExitCode === 0 ? 0 : 1);
    expect(stdout.trim().split("\n")).toEqual([
      'create database "aokit_drift_ID"',
      "diff /aokit_drift_",
      'drop database "aokit_drift_ID" with (force)',
      "end",
    ]);
    expect(stderr.includes("bun run db:migrate")).toBe(diffExitCode !== 0);
  },
);

test.each([
  ["postgresql://u:s3cret@localhost:1/app", "ECONNREFUSED"],
  ["s3cret", "DATABASE_URL is not a valid Postgres URL."],
])("the drift script explains a bad DATABASE_URL without printing it (%s)", async (url, text) => {
  const { stdout, stderr, exitCode } = await runDrift(0, url);
  expect(exitCode).toBe(1);
  expect(stderr).toContain(text);
  expect(stdout + stderr).not.toContain("s3cret");
});

const seedRelease = "2026.12.3";

const indexSchema = z.looseObject({
  release: z.string(),
  releases: z.record(z.string(), z.unknown()),
  modules: z.record(
    z.string(),
    z.looseObject({ latest: z.string(), versions: z.record(z.string(), z.unknown()) }),
  ),
});

/** The Registry index as it was at `seedRelease`, the last Release whose `client.ts` is a seed. */
async function indexAtSeedRelease(registry: string, text: string): Promise<string> {
  const index = indexSchema.parse(JSON.parse(text));
  const { modules } = z
    .object({ modules: z.record(z.string(), z.string()) })
    .parse(JSON.parse(await readFile(join(registry, "catalog", `${seedRelease}.json`), "utf8")));
  return JSON.stringify({
    ...index,
    release: seedRelease,
    releases: { [seedRelease]: index.releases[seedRelease] },
    modules: Object.fromEntries(
      Object.entries(modules).map(([name, latest]) => [
        name,
        {
          ...index.modules[name],
          latest,
          versions: { [latest]: index.modules[name]?.versions[latest] },
        },
      ]),
    ),
  });
}

test("update keeps a seed client.ts, and an install without DATABASE_URL generates a client better-auth typechecks with", async () => {
  const registry = join(await temporaryDirectory(), "registry");
  await cp(join(repoRoot, "registry"), registry, { recursive: true });
  await buildRegistry(join(repoRoot, "registry-src"), registry, { includePending: true });
  const indexPath = join(registry, "index.json");
  const currentIndex = await readFile(indexPath, "utf8");
  await writeFile(indexPath, await indexAtSeedRelease(registry, currentIndex));

  const commandContext: CommandContext = { version: cliVersion, env: {}, commands: [] };
  const directory = join(await temporaryDirectory(), "app");
  const created = await runCommand(createCommand, commandContext, {
    directory,
    modules: "next,prisma,better-auth",
    registry,
    yes: true,
    install: false,
    git: false,
  });
  if (!created.ok) throw new Error(created.error.message);
  const seedClient = await readFile(join(directory, "src/db/client.ts"), "utf8");
  expect(seedClient).toContain("new PrismaPg({ connectionString })");
  await run(directory, ["git", "init", "-q"]);
  await run(directory, ["git", "add", "-A"]);
  const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  const committed = await run(directory, [
    "git",
    ...identity,
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "-m",
    "init",
  ]);
  expect(committed.exitCode).toBe(0);

  await writeFile(indexPath, currentIndex);
  const updated = await runCommand(updateCommand, commandContext, {
    directory,
    registry,
    yes: true,
    install: false,
  });
  if (!updated.ok) throw new Error(updated.error.message);
  expect(await readFile(join(directory, "src/db/client.ts"), "utf8")).toBe(seedClient);
  const lockfile = z
    .looseObject({ files: z.record(z.string(), z.looseObject({ mode: z.string() })) })
    .parse(JSON.parse(await readFile(join(directory, "aokit.lock.json"), "utf8")));
  expect(lockfile.files["src/db/client.ts"]?.mode).toBe("seed");
  expect(lockfile.files["src/db/database-core.ts"]?.mode).toBe("managed");

  await rm(join(directory, ".env"));
  const installed = await run(directory, [process.execPath, "install"]);
  if (installed.exitCode !== 0) throw new Error(installed.stderr);
  expect(await Bun.file(join(directory, "src/db/generated/client.ts")).exists()).toBe(true);
  expect(await Bun.file(join(directory, "src/db/generated/browser.ts")).exists()).toBe(true);
  const typecheck = await run(directory, [process.execPath, "run", "typecheck"]);
  expect(typecheck.stdout).toBe("");
  expect(typecheck.exitCode).toBe(0);
}, 180_000);
