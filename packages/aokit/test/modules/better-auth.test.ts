import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { defineModule, parseManifest } from "@aokit/module";
import { z } from "zod";

import betterAuth from "../../../../registry-src/better-auth/module.ts";
import next from "../../../../registry-src/next/module.ts";
import prisma from "../../../../registry-src/prisma/module.ts";
import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { type CommandContext, runCommand } from "../../src/cli/command.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { updateCommand } from "../../src/cli/commands/update.ts";
import { cliVersion } from "../../src/cli/version.ts";
import type { EngineModule } from "../../src/engine/index.ts";
import { buildProject } from "../../src/pipeline/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const repoRoot = join(import.meta.dir, "..", "..", "..", "..");

const selection = ["next", "prisma", "better-auth"];

const layouts = [
  ["single", ""],
  ["monorepo", "apps/web/"],
] as const;

type LayoutName = (typeof layouts)[number][0];

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
}, 120_000);

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-better-auth-"));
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

async function run(directory: string, command: readonly string[]) {
  const child = Bun.spawn([...command], {
    cwd: directory,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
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

function sourceModule(name: string, module: unknown): EngineModule {
  return {
    manifest: parseManifest(module),
    readFile: (from) => readFileSync(join(repoRoot, "registry-src", name, from), "utf8"),
  };
}

/** A Module that adds a server plugin, a client plugin and a protected prefix. */
const contributor = defineModule({
  name: "org-plugin",
  version: "1.0.0",
  description: "Adds the organization plugin.",
  ops: [
    {
      op: "addImport",
      target: "web",
      extensionPoint: "auth.plugins",
      range: "^1",
      from: "better-auth/plugins",
      named: ["organization"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "auth.plugins",
      range: "^1",
      element: "organization()",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "auth.client-plugins",
      range: "^1",
      from: "better-auth/client/plugins",
      named: ["organizationClient"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "auth.client-plugins",
      range: "^1",
      element: "organizationClient()",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "auth.protected-prefixes",
      range: "^1",
      element: '"/dashboard"',
    },
  ],
});

/** Renders the selection, with the contributor when `contributed` is set, as path to content. */
async function renderFiles(
  layout: LayoutName,
  contributed: boolean,
): Promise<Record<string, string>> {
  const catalog = draftCatalog();
  const built = await buildProject({
    selection: contributed ? [...selection, "org-plugin"] : selection,
    available: [
      sourceModule("next", next),
      sourceModule("prisma", prisma),
      sourceModule("better-auth", betterAuth),
      { manifest: parseManifest(contributor), readFile: () => "" },
    ],
    answers: {},
    layout,
    catalog,
    context: { now: new Date(0), random: () => 0.5, env: {} },
    registry: {
      name: "official",
      source: "registry",
      release: catalog.release ?? "0.0.0",
      minCliVersion: "0.1.0",
    },
  });
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  return Object.fromEntries(vfs.paths().map((path) => [path, String(vfs.read(path))]));
}

const stubs = {
  "node_modules/better-auth/package.json": JSON.stringify({
    exports: {
      ".": "./index.js",
      "./adapters/prisma": "./prisma.js",
      "./next-js": "./next-js.js",
      "./plugins": "./plugins.js",
      "./cookies": "./cookies.js",
    },
  }),
  "node_modules/better-auth/index.js":
    "export const betterAuth = (options) => ({ options, api: { getSession: async ({ headers }) => { globalThis.lookups = (globalThis.lookups ?? 0) + 1; return headers.get('cookie') === null ? null : { user: { id: headers.get('cookie') } }; } } });",
  "node_modules/better-auth/prisma.js":
    "export const prismaAdapter = (client, options) => ({ client: client.name, ...options });",
  "node_modules/better-auth/next-js.js":
    'export const nextCookies = () => ({ id: "next-cookies" });',
  "node_modules/better-auth/plugins.js":
    'export const organization = () => ({ id: "organization" });',
  "node_modules/better-auth/cookies.js": `export const getSessionCookie = (request) =>
  /better-auth\\.session_token=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? null;`,
  "node_modules/next/package.json": JSON.stringify({
    exports: { "./server": "./server.js", "./headers": "./headers.js" },
  }),
  "node_modules/next/server.js":
    'export const NextResponse = { next: () => new Response("page") };',
  "node_modules/next/headers.js":
    'export const headers = async () => new Headers({ cookie: "user-1" });',
  "node_modules/react/index.js":
    "export const cache = (read) => { let result; return () => (result ??= read()); };",
  "node_modules/server-only/index.js": "",
};

/** Runs `script` in the web Target of a rendered Project whose libraries are stubs. */
async function runInWebTarget(
  layout: LayoutName,
  web: string,
  script: string,
  contributed = false,
): Promise<unknown> {
  const directory = await temporaryDirectory();
  const database = layout === "single" ? "src/db" : "packages/db";
  await writeFiles(directory, {
    ...(await renderFiles(layout, contributed)),
    ...stubs,
    [`${database}/database-core.ts`]: 'export const prisma = { name: "shared" };',
    [`${web}print.ts`]: script,
  });
  const printed = await run(join(directory, web), [process.execPath, "print.ts"]);
  if (printed.exitCode !== 0) throw new Error(printed.stderr);
  return JSON.parse(printed.stdout);
}

test.each(layouts)("better-auth writes its files in the web Target (%s)", async (layout, web) => {
  const files = await renderFiles(layout, false);
  expect(files[`${web}src/lib/auth-client.ts`]).toContain("inferAdditionalFields<typeof auth>()");
  expect(files[`${web}src/lib/auth-client.ts`]).toContain(
    'import type { auth } from "../server/auth-core"',
  );
  expect(files[`${web}src/app/api/auth/[...all]/route.ts`]).toContain("toNextJsHandler(auth)");
  expect(files[`${web}src/server/auth-core.ts`]).not.toContain("server-only");
  expect(files[`${web}src/server/auth.ts`]).toContain('import "server-only"');
  expect(files[`${web}src/lib/auth.ts`]).toBeUndefined();
  for (const name of ["auth-core", "auth", "auth-gate"]) {
    expect(files[`${web}src/server/${name}.ts`]).not.toContain("{{");
  }
});

test("the better-auth skill says the gate is not authorization", async () => {
  const files = await renderFiles("single", false);
  const skill = files[".claude/skills/better-auth/SKILL.md"];
  expect(skill).toContain("name: better-auth");
  expect(skill).toContain("The gate is not authorization");
  expect(skill).toContain("must call `getSession()`");
});

describe("better-auth server", () => {
  const printPlugins = `import { auth } from "./src/server/auth-core";
console.log(JSON.stringify([auth.options.database, auth.options.plugins.map((plugin) => plugin.id)]));
`;

  test.each(layouts)(
    "a contributed plugin precedes nextCookies, on the shared client (%s)",
    async (layout, web) => {
      const database = { client: "shared", provider: "postgresql" };
      expect(await runInWebTarget(layout, web, printPlugins)).toEqual([database, ["next-cookies"]]);
      expect(await runInWebTarget(layout, web, printPlugins, true)).toEqual([
        database,
        ["organization", "next-cookies"],
      ]);
    },
  );

  test.each(layouts)("getSession reads the request once per render (%s)", async (layout, web) => {
    const printed = await runInWebTarget(
      layout,
      web,
      `import { getSession } from "./src/server/auth";
const sessions = await Promise.all([getSession(), getSession()]);
console.log(JSON.stringify({ sessions, lookups: globalThis.lookups }));
`,
    );
    const session = { user: { id: "user-1" } };
    expect(printed).toEqual({ sessions: [session, session], lookups: 1 });
  });
});

/** A script that sends each path, with its cookie, through the proxy and prints the redirects. */
const visit = (requests: readonly (readonly [path: string, cookie?: string])[]) => `
import { proxy } from "./src/proxy";

const visited = [];
for (const [path, cookie] of ${JSON.stringify(requests)}) {
  const headers = cookie === undefined ? {} : { cookie };
  const response = await proxy(new Request("http://app.test" + path, { headers }));
  visited.push(response.headers.get("location"));
}
console.log(JSON.stringify(visited));
`;

describe("better-auth gate", () => {
  test.each(layouts)("never redirects when no prefix is listed (%s)", async (layout, web) => {
    const script = visit([["/"], ["/dashboard"], ["/sign-in"]]);
    expect(await runInWebTarget(layout, web, script)).toEqual([null, null, null]);
  });

  test.each(layouts)(
    "sends visitors without a session cookie from a listed prefix to sign-in (%s)",
    async (layout, web) => {
      const script = visit([
        ["/dashboard"],
        ["/dashboard/team?tab=a&page=2"],
        ["/dashboards"],
        ["/sign-in"],
        ["/dashboard", "better-auth.session_token=abc"],
      ]);
      expect(await runInWebTarget(layout, web, script, true)).toEqual([
        "http://app.test/sign-in?callbackUrl=%2Fdashboard",
        "http://app.test/sign-in?callbackUrl=%2Fdashboard%2Fteam%3Ftab%3Da%26page%3D2",
        null,
        null,
        null,
      ]);
    },
  );

  test.each(layouts)("runs in next's proxy and skips the auth routes (%s)", async (layout, web) => {
    const proxy = (await renderFiles(layout, false))[`${web}src/proxy.ts`];
    expect(proxy).toMatch(/proxySteps: ProxyStep\[\] = \[\s*authGateStep,?\s*\]/);
    expect(proxy).toMatch(/proxyBypass: string\[\] = \[\s*"\/api\/auth",?\s*\]/);
  });
});

test("contributed plugins keep their inferred API types", async () => {
  const directory = await temporaryDirectory();
  await writeFiles(directory, {
    ...(await renderFiles("single", true)),
    "src/inferred.ts": `import { authClient } from "./lib/auth-client";
import { auth, getSession, type Session } from "./server/auth";

type IsAny<T> = 0 extends 1 & T ? true : false;

export const serverApi: IsAny<typeof auth.api.createOrganization> = false;
export const clientApi: IsAny<typeof authClient.organization.create> = false;
export const readSession: () => Promise<Session | null> = getSession;
export const active = (session: Session): string | null | undefined =>
  session.session.activeOrganizationId;
// @ts-expect-error -- no plugin adds this method
void auth.api.createInvoice;
// @ts-expect-error -- no plugin adds this method
void authClient.invoice;
`,
  });
  const installed = await run(directory, [process.execPath, "install"]);
  if (installed.exitCode !== 0) throw new Error(installed.stderr);
  const typecheck = await run(directory, [process.execPath, "run", "typecheck"]);
  expect(typecheck.stdout).toBe("");
  expect(typecheck.exitCode).toBe(0);
}, 180_000);

const previousRelease = "2026.12.3";

const indexSchema = z.looseObject({
  releases: z.record(z.string(), z.unknown()),
  modules: z.record(z.string(), z.looseObject({ versions: z.record(z.string(), z.unknown()) })),
});

/** The Registry index as it was at `previousRelease`, the last one with better-auth 1.x. */
async function indexAtPreviousRelease(registry: string, text: string): Promise<string> {
  const index = indexSchema.parse(JSON.parse(text));
  const { modules } = z
    .object({ modules: z.record(z.string(), z.string()) })
    .parse(
      JSON.parse(await readFile(join(registry, "catalog", `${previousRelease}.json`), "utf8")),
    );
  return JSON.stringify({
    ...index,
    release: previousRelease,
    releases: { [previousRelease]: index.releases[previousRelease] },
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

test("update carries a user edit of src/lib/auth.ts to src/server/auth-core.ts", async () => {
  const registry = join(await temporaryDirectory(), "registry");
  await cp(join(repoRoot, "registry"), registry, { recursive: true });
  await buildRegistry(join(repoRoot, "registry-src"), registry, { includePending: true });
  const indexPath = join(registry, "index.json");
  const currentIndex = await readFile(indexPath, "utf8");
  await writeFile(indexPath, await indexAtPreviousRelease(registry, currentIndex));

  const commandContext: CommandContext = { version: cliVersion, env: {}, commands: [] };
  const directory = join(await temporaryDirectory(), "app");
  const created = await runCommand(createCommand, commandContext, {
    directory,
    modules: selection.join(","),
    registry,
    yes: true,
    install: false,
    git: false,
  });
  if (!created.ok) throw new Error(created.error.message);
  const oldPath = join(directory, "src/lib/auth.ts");
  const enabled = "  emailAndPassword: { enabled: true },\n";
  const providers = "  socialProviders: { github: { clientId: 'id', clientSecret: 'secret' } },\n";
  const original = await readFile(oldPath, "utf8");
  expect(original).toContain(enabled);
  await writeFile(oldPath, original.replace(enabled, `${enabled}${providers}`));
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
  const core = await readFile(join(directory, "src/server/auth-core.ts"), "utf8");
  expect(core).toContain(`${enabled}${providers}`);
  expect(core).toContain("plugins: [...plugins, nextCookies()]");
  expect(core).not.toContain("<<<<<<<");
  expect(await Bun.file(oldPath).exists()).toBe(false);
}, 60_000);

test("better-auth appends its models to the db.schema Region", async () => {
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  const schema = String(built.plan.vfs.read("src/db/prisma/schema.prisma"));
  expect(schema).toContain("// aokit:begin better-auth:schema");
  expect(schema).toContain("model Session {");
  expect(schema).toContain("model Verification {");
});

test("better-auth places dependencies in the web Target", async () => {
  const mono = await renderFiles("monorepo", false);
  const web = packageSchema.parse(JSON.parse(mono["apps/web/package.json"] ?? ""));
  const db = packageSchema.parse(JSON.parse(mono["packages/db/package.json"] ?? ""));
  expect(web.dependencies).toMatchObject({ "better-auth": "catalog:", "server-only": "catalog:" });
  expect(web.devDependencies?.auth).toBe("catalog:");
  expect(db.dependencies?.["better-auth"]).toBeUndefined();
  expect(db.devDependencies?.auth).toBeUndefined();

  const single = await renderFiles("single", false);
  const manifest = packageSchema.parse(JSON.parse(single["package.json"] ?? ""));
  expect(manifest.dependencies?.["better-auth"]).toBe("^1.7.32");
  expect(manifest.devDependencies?.auth).toBe("^1.7.32");
  expect(JSON.stringify([web, db, manifest])).not.toContain("@better-auth/cli");
});

test.each(layouts)("auth:generate writes a review file, never the schema (%s)", async (layout) => {
  for (const [names, runner] of [
    [selection, "&& bun run --cwd"],
    [[...selection, "dotenvx"], "&& bun run env:run bun run --cwd"],
  ] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- two small renders
    const built = await buildSelection(names, layout);
    if (!built.ok) throw new Error(built.error.message);
    const { scripts } = packageSchema.parse(
      JSON.parse(String(built.plan.vfs.read("package.json"))),
    );
    const script = scripts?.["auth:generate"];
    expect(script).toContain(`${runner} `);
    expect(script).toContain("--config src/server/auth-core.ts --output auth-review.prisma");
    expect(script).not.toContain("schema.prisma");
    expect(String(built.plan.vfs.read(".gitignore"))).toContain("auth-review.prisma");
  }
});

test("better-auth declares placeholder env examples and never a secret value", async () => {
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  const env = String(built.plan.vfs.read(".env"));
  expect(env).toMatch(/^BETTER_AUTH_SECRET=$/m);
  expect(env).toContain("BETTER_AUTH_URL=http://localhost:3000");
});

test("better-auth does not write src/proxy.ts", () => {
  const manifest = parseManifest(betterAuth);
  const targets = manifest.files.map((file) => file.to);
  expect(targets.some((path) => path.endsWith("proxy.ts"))).toBe(false);
  expect(manifest.provides.map((entry) => entry.capability)).toEqual(["auth"]);
});

test("better-auth appends its agents Region", async () => {
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin better-auth:agents");
  expect(agents).toContain("## better-auth");
});

test.each([
  [["better-auth"], "db.schema@^1"],
  [["prisma", "better-auth"], "web:app-router"],
] as const)("better-auth fails without its requirements (%j)", async (names, missing) => {
  const built = await buildSelection(names, "single");
  expect(built.ok).toBe(false);
  if (!built.ok) expect(built.error.message).toContain(missing);
});
