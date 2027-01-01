import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { defineModule, parseManifest } from "@aokit/module";
import { z } from "zod";

import nextSource from "../../../../registry-src/next/module.ts";
import { checkRegionBudget } from "../../../../tools/registry-build/region-budget.ts";
import type { EngineModule } from "../../src/engine/index.ts";
import { buildProject } from "../../src/pipeline/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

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
      "src/instrumentation.ts",
      "src/providers.tsx",
      "src/proxy-chain.ts",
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
      next: "^16.5.3",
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

  test.each([
    ["single", "./node_modules/next/dist/docs/"],
    ["monorepo", "apps/web/node_modules/next/dist/docs/"],
  ] as const)(
    "the Region points to the installed docs and names no subfolder (%s)",
    async (layout, pointer) => {
      const { plan } = await build(layout);
      expect(String(plan.vfs.read("AGENTS.md"))).toContain(`\`${pointer}\``);
    },
  );

  test.each([
    ["single", "tsconfig.json"],
    ["monorepo", "apps/web/tsconfig.json"],
  ] as const)(
    "ships the tsconfig settings Next would otherwise write itself (%s)",
    async (layout, path) => {
      const { plan } = await build(layout);
      const tsconfig: unknown = JSON.parse(String(plan.vfs.read(path)));
      expect(tsconfig).toMatchObject({
        compilerOptions: { esModuleInterop: true },
        include: ["next-env.d.ts", "src", ".next/types/**/*.ts", ".next/dev/types/**/*.ts"],
      });
    },
  );

  test("keeps the Region within the budget", () => {
    expect(checkRegionBudget([next])).toEqual([]);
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
      "next.plugins@1.1.0",
      "next.proxy@1.0.0",
      "next.proxy-bypass@1.0.0",
      "next.rewrites@1.0.0",
      "next.headers@1.0.0",
      "next.transpile-packages@1.0.0",
      "next.request-error-handlers@1.0.0",
      "next.startup-checks@1.0.0",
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

function contribution(extensionPoint: string, element: string) {
  return {
    op: "addToArray",
    target: "web",
    extensionPoint,
    range: "^1",
    element,
  } as const;
}

async function buildWithFixture(
  layout: "single" | "monorepo",
  definition: Pick<Parameters<typeof defineModule>[0], "ops" | "provides">,
) {
  const real: unknown = nextSource;
  const available: EngineModule[] = [
    {
      manifest: parseManifest(real),
      readFile: (from) => readFileSync(join(repositoryRoot, "registry-src", "next", from), "utf8"),
    },
    {
      manifest: parseManifest(
        defineModule({
          name: "next-fixture",
          version: "1.0.0",
          description: "Contributes to the next Extension points.",
          requires: ["web:app-router"],
          ...definition,
        }),
      ),
      readFile: () => "",
    },
  ];
  const built = await buildProject({
    selection: ["next", "next-fixture"],
    available,
    answers: {},
    layout,
    catalog: draftCatalog(),
    context: { now: new Date(0), random: () => 0.5, env: {} },
    registry: {
      name: "official",
      source: "registry",
      release: draftCatalog().release ?? "0.0.0",
      minCliVersion: "0.1.0",
    },
  });
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

const headerSchema = z.object({
  source: z.string(),
  headers: z.array(z.object({ key: z.string(), value: z.string() })),
});

const configSchema = z.looseObject({
  agentRules: z.boolean(),
  experimental: z.looseObject({ agentUpgrade: z.boolean() }),
  poweredByHeader: z.boolean(),
  transpilePackages: z.array(z.string()),
  headers: z.custom<() => Promise<unknown>>((value) => typeof value === "function"),
  rewrites: z.custom<() => Promise<unknown>>((value) => typeof value === "function"),
});

const configModuleSchema = z.object({
  default: z.union([
    z.custom<(phase: string, context: object) => Promise<unknown>>(
      (value) => typeof value === "function",
    ),
    z.looseObject({}),
  ]),
});

const proxyModuleSchema = z.object({
  proxy: z.custom<(request: Request) => Promise<Response>>((value) => typeof value === "function"),
  config: z.object({ matcher: z.array(z.string()) }),
});

const instrumentationSchema = z.object({
  register: z.custom<() => Promise<void>>((value) => typeof value === "function"),
  onRequestError: z.custom<(error: unknown, request: object, context: object) => Promise<void>>(
    (value) => typeof value === "function",
  ),
});

const nextServerStub = `export const NextResponse = {
  next: (init) => new Response("page", {
    headers: { "x-forwarded-cookie": init.request.headers.get("cookie") ?? "" },
  }),
};
`;

const temporaryDirectories: string[] = [];

/** Writes a render with a `next/server` stub and returns the web Target's directory. */
async function writeRender(built: Awaited<ReturnType<typeof build>>, layout: string) {
  const root = await mkdtemp(join(tmpdir(), "aokit-next-render-"));
  temporaryDirectories.push(root);
  const stubs: Record<string, string> = {
    "node_modules/next/package.json":
      '{ "name": "next", "exports": { "./server": "./server.js" } }',
    "node_modules/next/server.js": nextServerStub,
  };
  const files = [
    ...built.plan.vfs.paths().map((path) => [path, built.plan.vfs.read(path) ?? ""] as const),
    ...Object.entries(stubs),
  ];
  await Promise.all(
    files.map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }),
  );
  return join(root, layout === "single" ? "" : "apps/web");
}

async function importFrom<Schema extends z.ZodType>(path: string, schema: Schema) {
  const loaded: unknown = await import(path);
  return schema.parse(loaded);
}

async function resolvedConfig(directory: string) {
  const module = await importFrom(join(directory, "next.config.ts"), configModuleSchema);
  const exported = module.default;
  return configSchema.parse(
    typeof exported === "function"
      ? await exported("phase-production-build", { defaultConfig: {} })
      : exported,
  );
}

async function withRuntime<Result>(runtime: string, run: () => Promise<Result>) {
  const previous = process.env.NEXT_RUNTIME;
  process.env.NEXT_RUNTIME = runtime;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = previous;
  }
}

async function register(checks: readonly string[], runtime = "nodejs") {
  const built = await buildWithFixture("single", {
    ops: checks.map((check) => contribution("next.startup-checks", check)),
  });
  const directory = await writeRender(built, "single");
  const module = await importFrom(join(directory, "src/instrumentation.ts"), instrumentationSchema);
  await withRuntime(runtime, async () => {
    await module.register();
  });
}

async function reportError(error: unknown) {
  const built = await buildWithFixture("single", {
    ops: [
      contribution(
        "next.request-error-handlers",
        '() => Promise.reject(new Error("handler broke"))',
      ),
      contribution(
        "next.request-error-handlers",
        "(error) => { (globalThis as { reported?: unknown[] }).reported?.push(error); }",
      ),
    ],
  });
  const directory = await writeRender(built, "single");
  const module = await importFrom(join(directory, "src/instrumentation.ts"), instrumentationSchema);
  const reported: unknown[] = [];
  Object.assign(globalThis, { reported });
  const logged = spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await module.onRequestError(error, {}, {});
    return { reported, logged: logged.mock.calls.flat().map(String) };
  } finally {
    logged.mockRestore();
    Reflect.deleteProperty(globalThis, "reported");
  }
}

describe("next dev agent files", () => {
  afterAll(async () => {
    await Promise.all(
      temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  test.each(["single", "monorepo"] as const)(
    "turns off the blocks Next writes, also when another Module extends the config (%s)",
    async (layout) => {
      const built = await buildWithFixture(layout, {
        ops: [
          {
            op: "registerAt",
            target: "web",
            extensionPoint: "next.config",
            range: "^1",
            key: "skipTrailingSlashRedirect",
            expression: "true",
          },
          contribution("next.plugins", "async (config) => ({ ...config })"),
        ],
      });

      const config = await resolvedConfig(await writeRender(built, layout));

      expect(config).toMatchObject({
        agentRules: false,
        experimental: { agentUpgrade: false },
        skipTrailingSlashRedirect: true,
      });
    },
  );
});

const healthModuleSchema = z.object({
  GET: z.custom<() => Response>((value) => typeof value === "function"),
});

const serverDataSchema = z.object({
  contributedServer: z.object({
    server: z.object({ command: z.string(), readyPath: z.string() }).optional(),
  }),
});

const proxyBypassSchema = z.object({ proxyBypass: z.array(z.string()) });

describe("next health route", () => {
  afterAll(async () => {
    await Promise.all(
      temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  test.each(["single", "monorepo"] as const)(
    "is absent without playwright (%s)",
    async (layout) => {
      const built = await build(layout);
      const directory = await writeRender(built, layout);

      expect(built.plan.vfs.paths().filter((path) => path.includes("health"))).toEqual([]);
      const { proxyBypass } = await importFrom(join(directory, "src/proxy.ts"), proxyBypassSchema);
      expect(proxyBypass).toEqual([]);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "is the E2E ready path, skips the proxy and answers ok (%s)",
    async (layout) => {
      const built = await build(layout, ["next", "playwright"]);
      const directory = await writeRender(built, layout);
      const root = layout === "single" ? directory : join(directory, "..", "..");

      const route = join(directory, "src/app/api/health/route.ts");
      const { GET } = await importFrom(route, healthModuleSchema);
      const response = GET();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ok" });
      expect(await readFile(route, "utf8")).not.toMatch(/\bimport\b|\brequire\(/u);

      const server = await importFrom(join(root, "e2e/server.ts"), serverDataSchema);
      expect(server.contributedServer.server).toEqual({
        command: "bun run build && bun run start",
        readyPath: "/api/health",
      });
      const { proxyBypass } = await importFrom(join(directory, "src/proxy.ts"), proxyBypassSchema);
      expect(proxyBypass).toEqual(["/api/health"]);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "renders the same in either Module order (%s)",
    async (layout) => {
      const render = async (names: readonly string[]) => {
        const { plan } = await build(layout, names);
        return plan.vfs.paths().map((path) => [path, plan.vfs.read(path)]);
      };

      expect(await render(["playwright", "next"])).toEqual(await render(["next", "playwright"]));
    },
  );
});

describe("next request pipeline", () => {
  afterAll(async () => {
    await Promise.all(
      temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  test.each(["single", "monorepo"] as const)(
    "renders alone with the security headers and no powered-by header (%s)",
    async (layout) => {
      const config = await resolvedConfig(await writeRender(await build(layout), layout));

      expect(config.poweredByHeader).toBe(false);
      const [rule] = z.array(headerSchema).parse(await config.headers());
      expect(rule?.source).toBe("/:path*");
      expect(rule?.headers.map((header) => header.key)).toEqual([
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "Permissions-Policy",
        "Strict-Transport-Security",
      ]);
      expect(rule?.headers[1]?.value).toBe("SAMEORIGIN");
      expect(rule?.headers[4]?.value).not.toContain("includeSubDomains");
      expect(await config.rewrites()).toEqual([]);
    },
  );

  test.each(["single", "monorepo"] as const)(
    "takes rewrites, headers, transpiled packages and both plugin shapes (%s)",
    async (layout) => {
      const built = await buildWithFixture(layout, {
        ops: [
          contribution("next.rewrites", '{ source: "/a", destination: "/b" }'),
          contribution("next.headers", '{ source: "/c", headers: [] }'),
          contribution("next.transpile-packages", '"shared-ui"'),
          contribution(
            "next.plugins",
            '(config) => () => Promise.resolve({ ...config, distDir: "first" })',
          ),
          contribution("next.plugins", '(config) => ({ ...config, basePath: "/second" })'),
        ],
      });
      const config = await resolvedConfig(await writeRender(built, layout));

      expect(config).toMatchObject({
        distDir: "first",
        basePath: "/second",
        transpilePackages: ["shared-ui"],
      });
      expect(await config.rewrites()).toEqual([{ source: "/a", destination: "/b" }]);
      expect(await config.headers()).toHaveLength(2);
    },
  );

  test("a default export wrapped by the user keeps every key while the plugins are plain", async () => {
    const built = await buildWithFixture("single", {
      ops: [
        {
          op: "registerAt",
          target: "web",
          extensionPoint: "next.config",
          range: "^1",
          key: "output",
          expression: '"standalone"',
        },
        contribution("next.plugins", '(config) => ({ ...config, basePath: "/plugin" })'),
      ],
    });
    const directory = await writeRender(built, "single");
    const path = join(directory, "next.config.ts");
    const last = "export default plugins.reduce((config, plugin) => plugin(config), nextConfig);";
    const source = await readFile(path, "utf8");
    expect(source).toContain(last);
    await writeFile(
      path,
      source.replace(
        last,
        `const withCustom = (config: object) => ({ ...config, distDir: "custom" });\n\n${last
          .replace("export default ", "export default withCustom(")
          .replace(/;$/, ");")}`,
      ),
    );
    const config = await resolvedConfig(directory);

    expect(config).toMatchObject({ output: "standalone", basePath: "/plugin", distDir: "custom" });
    expect(await config.headers()).toHaveLength(1);
  });

  test("async plugins get the resolved config of the previous one, with Next's phase", async () => {
    const built = await buildWithFixture("single", {
      ops: [
        contribution("next.plugins", "(config) => (phase) => ({ ...config, distDir: phase })"),
        contribution(
          "next.plugins",
          "(config) => Promise.resolve({ ...config, basePath: `/${config.distDir}` })",
        ),
      ],
    });
    const config = await resolvedConfig(await writeRender(built, "single"));

    expect(config).toMatchObject({
      distDir: "phase-production-build",
      basePath: "/phase-production-build",
    });
  });

  test.each(["single", "monorepo"] as const)(
    "runs contributed proxy steps behind a literal matcher (%s)",
    async (layout) => {
      const built = await buildWithFixture(layout, {
        ops: [
          contribution(
            "next.proxy",
            '({ requestHeaders }) => { requestHeaders.set("cookie", "seen=1"); return undefined; }',
          ),
          contribution("next.proxy-bypass", '"/ingest"'),
        ],
      });
      const directory = await writeRender(built, layout);
      const module = await importFrom(join(directory, "src/proxy.ts"), proxyModuleSchema);

      const page = await module.proxy(new Request("http://app.test/"));
      expect(page.headers.get("x-forwarded-cookie")).toBe("seen=1");
      const ingest = await module.proxy(new Request("http://app.test/ingest/e"));
      expect(ingest.headers.get("x-forwarded-cookie")).toBe("");
      expect(module.config.matcher).toEqual(["/((?!_next/|.*\\..*).*)"]);
      expect(String(built.plan.vfs.paths())).toContain("src/proxy.ts");
    },
  );

  test("a failing error handler is logged and the others still run", async () => {
    const error = new Error("boom");
    const { reported, logged } = await reportError(error);

    expect(reported).toEqual([error]);
    expect(logged.join(" ")).toContain("handler broke");
  });

  test.each([
    ["a premature close", { code: "ERR_STREAM_PREMATURE_CLOSE" }],
    ["an aborted render", new Error("The destination stream closed early.")],
  ])("no handler runs for %s", async (_name, error) => {
    const { reported, logged } = await reportError(error);

    expect(reported).toEqual([]);
    expect(logged).toEqual([]);
  });

  test.each([["a string"], [null], [undefined], [{}]])(
    "handlers still run for %p",
    async (error) => {
      const { reported } = await reportError(error);

      expect(reported).toEqual([error]);
    },
  );

  test("register rejects with every failed check, after running all of them", async () => {
    const failure = await register([
      '() => { throw new Error("DATABASE_URL is missing"); }',
      '() => Promise.reject(new Error("AUTH_SECRET is missing"))',
    ]).catch((error: unknown) => error);

    expect(String(failure)).toContain("DATABASE_URL is missing\nAUTH_SECRET is missing");
  });

  test("register waits for a slow check before the next one", async () => {
    const order: string[] = [];
    Object.assign(globalThis, { order });
    const record = "(globalThis as unknown as { order: string[] }).order.push";

    await register([
      `async () => { await new Promise((done) => setTimeout(done, 20)); ${record}("slow"); }`,
      `() => { ${record}("fast"); }`,
    ]);

    expect(order).toEqual(["slow", "fast"]);
    Reflect.deleteProperty(globalThis, "order");
  });

  test("register runs nothing off the Node runtime or without checks", async () => {
    await register(['() => { throw new Error("ran"); }'], "edge");
    await register([]);
  });

  test.each(["single", "monorepo"] as const)(
    "scripts go through env:run when env is encrypted (%s)",
    async (layout) => {
      const built = await buildWithFixture(layout, {
        provides: [{ capability: "env:encryption" }],
      });
      const directory = layout === "single" ? "." : "apps/web";

      expect(manifestAt(built.plan.vfs, "package.json").scripts).toMatchObject({
        dev: `bun run env:run bun run --cwd ${directory} next dev`,
        build: `bun run env:run bun run --cwd ${directory} next build`,
        start: `bun run env:run bun run --cwd ${directory} next start`,
      });
    },
  );

  test("the skill explains the src/server convention", async () => {
    const { plan } = await build("single");
    const skill = String(plan.vfs.read(".claude/skills/next/SKILL.md"));

    for (const phrase of ["src/server/actions", "src/server/data", "-core.ts", "server-only"]) {
      expect(skill).toContain(phrase);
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
