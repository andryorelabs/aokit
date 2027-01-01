import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import playwright from "../../../../registry-src/playwright/module.ts";
import type { EngineModule } from "../../src/engine/index.ts";
import { buildProject } from "../../src/pipeline/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const playwrightModule: EngineModule = {
  manifest: parseManifest(playwright),
  readFile: (from) =>
    readFileSync(join(import.meta.dir, "../../../../registry-src/playwright", from), "utf8"),
};

function fixtureModule(manifest: Record<string, unknown>): EngineModule {
  return {
    manifest: parseManifest({ version: "1.0.0", description: "Fixture Module.", ...manifest }),
    readFile: () => "",
  };
}

const webBase = fixtureModule({ name: "web-base", provides: ["web", "web:spa"] });

function serverContributor(name: string, command: string): EngineModule {
  return fixtureModule({
    name,
    ops: [
      {
        op: "registerAt",
        target: "root",
        extensionPoint: "e2e.server",
        range: "^1.0.0",
        key: "server",
        expression: `{ command: "${command}", readyPath: "/api/health" }`,
      },
    ],
  });
}

function buildWith(selection: string[], contributors: EngineModule[]) {
  return buildProject({
    selection,
    available: [webBase, playwrightModule, ...contributors],
    answers: {},
    layout: "single",
    catalog: draftCatalog(),
    context: { now: new Date(0), random: () => 0.5, env: {} },
    registry: {
      name: "official",
      source: "registry",
      release: "2026.12.5",
      minCliVersion: "0.1.0",
    },
  });
}

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

test.each(["single", "monorepo"] as const)(
  "playwright writes the config, smoke spec and script (%s)",
  async (layout) => {
    const built = await buildSelection(["vite-react", "playwright"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    expect(String(vfs.read("playwright.config.ts"))).toContain("testMatch");
    expect(String(vfs.read("e2e/smoke.e2e.ts"))).toContain("./fixtures");
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.scripts).toMatchObject({
      "test:e2e": "playwright test --grep-invert @quarantine",
      "test:e2e:quarantine": "playwright test --grep @quarantine --pass-with-no-tests",
      "lint:quarantine": "bun scripts/e2e/lint-quarantine.ts",
      "e2e:flaky": "bun scripts/e2e/flaky-summary.ts",
    });
    expect(manifest.scripts.check).toContain("bun run lint:quarantine");
    expect(vfs.paths()).toContain("scripts/e2e/lint-quarantine.ts");
    expect(vfs.paths()).toContain("scripts/e2e/flaky-summary.ts");
    expect(manifest.devDependencies["@types/bun"]).toStartWith("^");
    expect(manifest.devDependencies["@playwright/test"]).toBe("^1.65.0");
  },
);

test("playwright appends its agents Region", async () => {
  const built = await buildSelection(["vite-react", "playwright"], "single");
  if (!built.ok) throw new Error(built.error.message);
  expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## playwright");
});

test("playwright without a web base fails resolution", async () => {
  const built = await buildSelection(["playwright"], "single");
  expect(built.ok).toBe(false);
  if (!built.ok) expect(built.error.message).toContain("web");
});

test.each([
  ["single", "next", "3000"],
  ["monorepo", "next", "3000"],
  ["single", "vite-react", "5173"],
  ["monorepo", "vite-react", "5173"],
  ["single", "astro", "4321"],
  ["monorepo", "astro", "4321"],
] as const)("the %s config for %s waits on port %s", async (layout, base, port) => {
  const built = await buildSelection([base, "playwright"], layout);
  if (!built.ok) throw new Error(built.error.message);
  const config = String(built.plan.vfs.read("playwright.config.ts"));
  expect(config.match(/localhost:\d+/gu)).toEqual([`localhost:${port}`]);
});

const playwrightStub =
  'export const defineConfig = (config) => config; export const devices = { "Desktop Chrome": {} };\n';

/** The files of a Plan on disk, with a stub `@playwright/test`, so the rendered config can run. */
async function renderedProject(vfs: { paths(): string[]; read(path: string): unknown }) {
  const directory = await mkdtemp(join(tmpdir(), "aokit-playwright-"));
  await Promise.all(
    vfs.paths().map((path) => Bun.write(join(directory, path), String(vfs.read(path)))),
  );
  await Bun.write(join(directory, "node_modules/@playwright/test/index.js"), playwrightStub);
  return {
    async run(source: string, env: Record<string, string>): Promise<string> {
      const child = Bun.spawn([process.execPath, "--no-env-file", "-e", source], {
        cwd: directory,
        env: { PATH: process.env.PATH ?? "", ...env },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (code !== 0) throw new Error(stderr);
      return stdout;
    },
    async [Symbol.asyncDispose]() {
      await rm(directory, { recursive: true, force: true });
    },
  };
}

const configSchema = z.object({
  forbidOnly: z.boolean(),
  retries: z.number(),
  reporter: z.union([z.string(), z.array(z.tuple([z.string()], z.unknown()))]),
  use: z.object({ baseURL: z.string(), trace: z.string(), screenshot: z.string() }),
  webServer: z.object({
    command: z.string(),
    url: z.string(),
    reuseExistingServer: z.boolean(),
    timeout: z.number(),
  }),
});

async function loadConfig(
  names: readonly string[],
  env: Record<string, string>,
  layout: "single" | "monorepo" = "single",
) {
  const built = await buildSelection([...names, "playwright"], layout);
  if (!built.ok) throw new Error(built.error.message);
  await using project = await renderedProject(built.plan.vfs);
  const printed = await project.run(
    'import config from "./playwright.config.ts"; console.log(JSON.stringify(config));',
    env,
  );
  return configSchema.parse(JSON.parse(printed));
}

test.each(["next", "vite-react", "astro"] as const)(
  "the %s config has the CI settings only when CI is set",
  async (base) => {
    const onCI = await loadConfig([base], { CI: "true" });
    expect(onCI.forbidOnly).toBe(true);
    expect(onCI.retries).toBe(1);
    expect(onCI.use.trace).toBe("on-first-retry");
    expect(onCI.use.screenshot).toBe("only-on-failure");
    expect(onCI.webServer.reuseExistingServer).toBe(false);
    expect(onCI.webServer.timeout).toBe(120_000);
    expect(onCI.reporter).toEqual([
      ["html", { open: "never" }],
      ["github"],
      ["json", { outputFile: "test-results/results.json" }],
    ]);

    const local = await loadConfig([base], {});
    expect(local.forbidOnly).toBe(false);
    expect(local.retries).toBe(0);
    expect(local.reporter).toBe("list");
    expect(local.webServer.reuseExistingServer).toBe(true);
    expect(local.webServer.command).toBe("bun run dev");
  },
);

test.each([
  ["next", "bun run build && bun run start"],
  ["vite-react", "bun run build && bun run preview --port 5173 --strictPort"],
  ["astro", "bun run build && bun run preview --port 4321"],
] as const)("the %s config serves the production output on CI", async (base, command) => {
  const onCI = await loadConfig([base], { CI: "true" });
  expect(onCI.webServer.command).toBe(command);
});

test("without a contribution the ready path is / and the address can be overridden", async () => {
  const local = await loadConfig(["vite-react"], {});
  expect(local.webServer.url).toBe("http://localhost:5173/");
  const overridden = await loadConfig(["vite-react"], {
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:9999",
  });
  expect(overridden.use.baseURL).toBe("http://127.0.0.1:9999");
  expect(overridden.webServer.url).toBe("http://127.0.0.1:9999/");
});

test.each([[["web-base", "playwright", "health"]], [["health", "playwright", "web-base"]]])(
  "a contribution to e2e.server sets the server data, selected as %j",
  async (selection) => {
    const built = await buildWith(selection, [serverContributor("health", "bun run serve")]);
    if (!built.ok) throw new Error(built.error.message);
    await using project = await renderedProject(built.plan.vfs);
    const printed = await project.run(
      'import config from "./playwright.config.ts"; console.log(JSON.stringify(config));',
      { CI: "true" },
    );
    const { webServer } = configSchema.parse(JSON.parse(printed));
    expect(webServer.command).toBe("bun run serve");
    expect(webServer.url).toBe("http://localhost:5173/api/health");
  },
);

test("two contributions to e2e.server fail with a typed error", async () => {
  const failure = await buildWith(
    ["web-base", "playwright", "first", "second"],
    [serverContributor("first", "bun run one"), serverContributor("second", "bun run two")],
  ).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: "ops.key-conflict" });
});

test.each(["vite-react", "astro"] as const)(
  "playwright types the Node globals of its config in a %s Project",
  async (base) => {
    const built = await buildSelection([base, "playwright"], "single");
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    expect(manifest.devDependencies["@types/node"]).toStartWith("^");
  },
);

test("playwright ignores its report directories", async () => {
  const built = await buildSelection(["vite-react", "playwright"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const ignored = String(built.plan.vfs.read(".gitignore")).split("\n");
  expect(ignored).toContain("test-results");
  expect(ignored).toContain("playwright-report");
});
