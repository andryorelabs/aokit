import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { distinctIdFromCookie } from "../../../../registry-src/posthog/files/src/analytics/distinct-id.ts";
import {
  postHogHost,
  postHogRewrites,
  postHogUiHost,
} from "../../../../registry-src/posthog/files/src/analytics/rewrites.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

const base = ["next", "posthog"] as const;

async function build(layout: "single" | "monorepo", names: readonly string[] = base) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

describe("posthog", () => {
  test.each([
    [undefined, "https://us.i.posthog.com"],
    ["", "https://us.i.posthog.com"],
    ["https://eu.i.posthog.com", "https://eu.i.posthog.com"],
  ])("resolves the configured host %p", (configured, host) => {
    expect(postHogHost(configured)).toBe(host);
  });

  test.each(["single", "monorepo"] as const)(
    "writes instrumentation, server capture and client env keys, with no provider (%s)",
    async (layout) => {
      const vfs = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      const client = String(vfs.read(`${directory}src/instrumentation-client.ts`));
      expect(client).toContain('api_host: "/ingest"');
      expect(client).toContain("ui_host: postHogUiHost(host)");
      expect(client).toContain("capture_exceptions: true");
      expect(client).toContain("mask_personal_data_properties: true");
      expect(client).toContain("maskAllInputs: true");
      expect(vfs.has(`${directory}src/analytics/provider.tsx`)).toBe(false);
      expect(String(vfs.read(`${directory}src/providers.tsx`))).not.toContain("Analytics");
      expect(String(vfs.read(`${directory}src/server/posthog.ts`))).toContain(
        'import "server-only";',
      );
      const proxy = String(vfs.read(`${directory}src/proxy.ts`));
      expect(proxy).toContain('"/ingest"');
      const instrumentation = String(vfs.read(`${directory}src/instrumentation.ts`));
      expect(instrumentation).toContain("captureRequestError");
      const env = String(vfs.read(`${directory}.env`));
      expect(env).toContain("NEXT_PUBLIC_POSTHOG_KEY=");
      expect(env).toContain("NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com");
      expect(env).toContain("POSTHOG_API_KEY=");
      expect(env).toContain("POSTHOG_PROJECT_ID=");
    },
  );

  test.each([
    ["single", ["next", "posthog"]],
    ["monorepo", ["next", "posthog"]],
    ["single", ["next", "next-intl", "posthog"]],
    ["monorepo", ["next", "next-intl", "posthog"]],
  ] as const)("registers rewrites and the source map plugin (%s, %s)", async (layout, names) => {
    const vfs = await build(layout, names);
    const directory = layout === "single" ? "" : "apps/web/";
    const config = String(vfs.read(`${directory}next.config.ts`));
    expect(config).toContain("skipTrailingSlashRedirect: true");
    expect(config).toContain("...postHogRewrites(");
    expect(config).toContain("./src/analytics/rewrites");
    expect(config).toContain("withPostHogSourceMaps");
    expect(config).toContain("./src/analytics/source-maps");
    if (names.length === 3) {
      expect(config).toContain('createNextIntlPlugin("./src/i18n/request.ts")');
    }
  });

  test("places its dependencies per Target", async () => {
    const names = ["posthog-js", "posthog-node", "@posthog/nextjs-config", "server-only"];
    const single = packageSchema.parse(
      JSON.parse(String((await build("single")).read("package.json"))),
    );
    for (const name of names) expect(single.dependencies).toHaveProperty([name]);
    const web = packageSchema.parse(
      JSON.parse(String((await build("monorepo")).read("apps/web/package.json"))),
    );
    for (const name of names) expect(web.dependencies?.[name]).toBe("catalog:");
  });

  test("adds its new dependencies to the draft Catalog", () => {
    expect(draftCatalog().dependencies).toMatchObject({
      "posthog-node": "^6.13.5",
      "@posthog/nextjs-config": "^2.0.1",
      "server-only": "^0.0.1",
    });
  });

  test("appends the agents Region", async () => {
    expect(String((await build("single")).read("AGENTS.md"))).toContain(
      "aokit:begin posthog:agents",
    );
  });

  test.each([
    ["single", "./node_modules/posthog-js/skills/"],
    ["monorepo", "apps/web/node_modules/posthog-js/skills/"],
  ] as const)("says to read the shipped skills before writing code (%s)", async (layout, path) => {
    expect(String((await build(layout)).read("AGENTS.md"))).toContain(
      `Before writing PostHog code, read \`${path}\`.`,
    );
  });

  test("fails without a Next base, naming the missing requirement", async () => {
    const built = await buildSelection(["posthog"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("next.plugins");
  });

  test("fails on a base without the App Router", async () => {
    const built = await buildSelection(["vite-react", "posthog"], "single");
    expect(built.ok).toBe(false);
  });

  test.each([
    ["single", "src/env.ts"],
    ["monorepo", "packages/config/src/env.ts"],
  ] as const)(
    "validates both public keys as client keys with t3-env (%s)",
    async (layout, path) => {
      const env = String((await build(layout, ["next", "posthog", "t3-env"])).read(path));
      const client = env.slice(env.indexOf("const client"), env.indexOf("const runtimeEnv"));
      expect(client).toContain("NEXT_PUBLIC_POSTHOG_KEY: z.string().min(1).optional()");
      expect(client).toContain("NEXT_PUBLIC_POSTHOG_HOST: z.url().optional()");
      expect(env).toContain("NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY");
      expect(env).toContain("NEXT_PUBLIC_POSTHOG_HOST: process.env.NEXT_PUBLIC_POSTHOG_HOST");
    },
  );
});

describe("PostHog rewrites", () => {
  test.each([
    ["https://us.i.posthog.com", "https://us-assets.i.posthog.com", "https://us.posthog.com"],
    ["https://eu.i.posthog.com", "https://eu-assets.i.posthog.com", "https://eu.posthog.com"],
    ["https://eu.i.posthog.com/", "https://eu-assets.i.posthog.com", "https://eu.posthog.com"],
    ["https://ph.example.test", "https://ph.example.test", "https://ph.example.test"],
  ])("routes %s through /ingest", (host, assets, ui) => {
    const api = host.replace(/\/$/u, "");
    expect(postHogRewrites(host)).toEqual([
      { source: "/ingest/static/:path*", destination: `${assets}/static/:path*` },
      { source: "/ingest/array/:path*", destination: `${assets}/array/:path*` },
      { source: "/ingest/:path*", destination: `${api}/:path*` },
    ]);
    expect(postHogUiHost(host)).toBe(ui);
  });
});

function cookieOf(value: string) {
  return `theme=dark; ph_phc_test_posthog=${encodeURIComponent(value)}; other=1`;
}

describe("distinctIdFromCookie", () => {
  test("reads the distinct id from the PostHog cookie", () => {
    expect(distinctIdFromCookie(cookieOf('{"distinct_id":"user-1"}'))).toBe("user-1");
  });

  test.each([
    undefined,
    "",
    "theme=dark",
    "ph_phc_test_posthog=%E0%A4%A",
    "ph_phc_test_posthog=not-json",
    cookieOf("null"),
    cookieOf('"user-1"'),
    cookieOf("{}"),
    cookieOf('{"distinct_id":5}'),
    cookieOf('{"distinct_id":""}'),
  ])("returns nothing for %p", (cookie) => {
    expect(distinctIdFromCookie(cookie)).toBeUndefined();
  });
});

const temporaryDirectories: string[] = [];

const stubs: Record<string, string> = {
  "node_modules/server-only/index.js": "",
  "node_modules/posthog-js/index.js": `export const posthog = {
  init: (key, options) => globalThis.postHogInits.push({ key, options }),
};`,
  "node_modules/posthog-node/index.js": `export class PostHog {
  constructor(key, options) {
    this.options = options;
    globalThis.postHogClients.push({ key, options });
  }
  async captureExceptionImmediate(error, options) {
    globalThis.postHogCaptures.push({ error, options });
  }
}`,
  "node_modules/@posthog/nextjs-config/index.js": `export const withPostHogConfig = (config, options) => ({ ...config, postHog: options });`,
};

const serverSchema = z.object({
  getPostHogServer: z.custom<() => object | null>((value) => typeof value === "function"),
});

const requestErrorSchema = z.object({
  captureRequestError: z.custom<
    (error: unknown, request: object, context: object) => Promise<void>
  >((value) => typeof value === "function"),
});

const sourceMapsSchema = z.object({
  withPostHogSourceMaps: z.custom<(config: object) => object>(
    (value) => typeof value === "function",
  ),
});

async function writeRender() {
  const vfs = await build("single");
  const root = await mkdtemp(join(tmpdir(), "aokit-posthog-"));
  temporaryDirectories.push(root);
  const files = [
    ...vfs.paths().map((path) => [path, vfs.read(path) ?? ""] as const),
    ...Object.entries(stubs),
  ];
  await Promise.all(
    files.map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }),
  );
  return root;
}

function applyEnv(entries: readonly (readonly [string, string | undefined])[]) {
  for (const [key, value] of entries) {
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else process.env[key] = value;
  }
}

async function withEnv<Result>(
  values: Record<string, string | undefined>,
  run: () => Promise<Result>,
) {
  const previous = Object.keys(values).map((key) => [key, process.env[key]] as const);
  applyEnv(Object.entries(values));
  try {
    return await run();
  } finally {
    applyEnv(previous);
  }
}

/**
 * Renders a Project, reports one request error through it and returns what reached posthog-node.
 */
async function report(env: Record<string, string | undefined>, headers: object) {
  const root = await writeRender();
  const clients: unknown[] = [];
  const captures: unknown[] = [];
  Object.assign(globalThis, { postHogClients: clients, postHogCaptures: captures });
  const error = new Error("boom");
  await withEnv(env, async () => {
    const loaded: unknown = await import(join(root, "src/analytics/request-error.ts"));
    const { captureRequestError } = requestErrorSchema.parse(loaded);
    const request = { path: "/a?email=x", method: "GET", headers };
    await captureRequestError(error, request, { routePath: "/a" });
    await captureRequestError(error, request, { routePath: "/a" });
  });
  return { root, error, clients, captures };
}

describe("PostHog server capture", () => {
  afterAll(async () => {
    await Promise.all(
      temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  const enabled = {
    NEXT_RUNTIME: "nodejs",
    NEXT_PUBLIC_POSTHOG_KEY: "phc_test",
    NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
  };

  test("captures a request error with the cookie's distinct id on one client", async () => {
    Reflect.deleteProperty(globalThis, Symbol.for("aokit.posthog"));
    const { error, clients, captures } = await report(enabled, {
      cookie: cookieOf('{"distinct_id":"user-1"}'),
    });

    expect(clients).toEqual([{ key: "phc_test", options: { host: "https://eu.i.posthog.com" } }]);
    const capture = {
      error,
      options: { distinctId: "user-1", properties: { method: "GET", routePath: "/a" } },
    };
    expect(captures).toEqual([capture, capture]);
  });

  test.each([
    ["the key is unset", { ...enabled, NEXT_PUBLIC_POSTHOG_KEY: undefined }],
    ["the runtime is not Node", { ...enabled, NEXT_RUNTIME: "edge" }],
  ])("starts no server client when %s", async (_, env) => {
    Reflect.deleteProperty(globalThis, Symbol.for("aokit.posthog"));
    const { clients, captures } = await report(env, {});

    expect(clients).toEqual([]);
    expect(captures).toEqual([]);
  });

  test("returns no client without a key", async () => {
    const root = await writeRender();
    const loaded: unknown = await import(join(root, "src/server/posthog.ts"));
    const { getPostHogServer } = serverSchema.parse(loaded);
    await withEnv({ NEXT_PUBLIC_POSTHOG_KEY: undefined }, () => {
      expect(getPostHogServer()).toBeNull();
      return Promise.resolve();
    });
  });

  test.each([
    [undefined, "1"],
    ["phx_test", undefined],
    ["", "1"],
  ])("leaves source map upload off for key %p and project %p", async (key, project) => {
    const root = await writeRender();
    const loaded: unknown = await import(join(root, "src/analytics/source-maps.ts"));
    const { withPostHogSourceMaps } = sourceMapsSchema.parse(loaded);
    await withEnv({ POSTHOG_API_KEY: key, POSTHOG_PROJECT_ID: project }, () => {
      const config = { reactCompiler: true };
      expect(withPostHogSourceMaps(config)).toBe(config);
      return Promise.resolve();
    });
  });

  test("uploads with both keys without failing the build", async () => {
    const root = await writeRender();
    const loaded: unknown = await import(join(root, "src/analytics/source-maps.ts"));
    const { withPostHogSourceMaps } = sourceMapsSchema.parse(loaded);
    await withEnv(
      {
        POSTHOG_API_KEY: "phx_test",
        POSTHOG_PROJECT_ID: "1",
        NEXT_PUBLIC_POSTHOG_HOST: undefined,
      },
      () => {
        expect(withPostHogSourceMaps({})).toEqual({
          postHog: {
            personalApiKey: "phx_test",
            projectId: "1",
            host: "https://us.i.posthog.com",
            sourcemaps: { failOnError: false, deleteAfterUpload: true },
          },
        });
        return Promise.resolve();
      },
    );
  });
});

/**
 * Renders a Project, loads its client instrumentation and returns what reached posthog-js.
 */
async function startClient(env: Record<string, string | undefined>) {
  const root = await writeRender();
  const inits: unknown[] = [];
  Object.assign(globalThis, { postHogInits: inits });
  await withEnv(env, async () => {
    await import(join(root, "src/instrumentation-client.ts"));
  });
  return inits;
}

describe("PostHog client instrumentation", () => {
  afterAll(async () => {
    await Promise.all(
      temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  test.each([undefined, ""])("starts nothing when the key is %p", async (key) => {
    expect(await startClient({ NEXT_PUBLIC_POSTHOG_KEY: key })).toEqual([]);
  });

  test("starts posthog-js through /ingest with the key set", async () => {
    const inits = await startClient({
      NEXT_PUBLIC_POSTHOG_KEY: "phc_test",
      NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
    });

    expect(inits).toMatchObject([
      { key: "phc_test", options: { api_host: "/ingest", ui_host: "https://eu.posthog.com" } },
    ]);
  });
});
