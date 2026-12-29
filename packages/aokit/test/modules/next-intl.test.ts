import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { defineModule, parseManifest } from "@aokit/module";
import { z } from "zod";

import type { EngineModule } from "../../src/engine/index.ts";
import { buildProject } from "../../src/pipeline/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const sourceRoot = join(import.meta.dir, "..", "..", "..", "..", "registry-src");

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
});

const layoutSchema = z.object({
  default: z.custom<(props: { children: string }) => Promise<unknown>>(
    (value) => typeof value === "function",
  ),
});

const base = ["next", "next-intl"] as const;

async function build(layout: "single" | "monorepo", names: readonly string[] = base) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

const jsxRuntime = `export const jsx = (type, props) => ({ type, props });
export const jsxs = jsx;
export const jsxDEV = jsx;`;

/**
 * Runs a rendered root layout against stubbed libraries and returns its element tree.
 */
async function renderLayout(
  source: string,
  request: { locale: string; messages: Record<string, string> },
): Promise<unknown> {
  const root = await mkdtemp(join(tmpdir(), "aokit-layout-"));
  const stubs: Record<string, string> = {
    "src/app/layout.tsx": source,
    "src/providers.js": `export const Providers = "Providers";`,
    "src/styles.js": "",
    "node_modules/react/jsx-runtime.js": jsxRuntime,
    "node_modules/react/jsx-dev-runtime.js": jsxRuntime,
    "node_modules/next-intl/index.js": `export const NextIntlClientProvider = "NextIntlClientProvider";`,
    "node_modules/next-intl/request.json": JSON.stringify(request),
    "node_modules/next-intl/server.js": `import request from "./request.json";
export const getLocale = async () => request.locale;
export const getMessages = async () => request.messages;`,
  };
  try {
    await Promise.all(
      Object.entries(stubs).map(async ([path, content]) => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }),
    );
    const loaded: unknown = await import(join(root, "src/app/layout.tsx"));
    const { default: RootLayout } = layoutSchema.parse(loaded);
    return await RootLayout({ children: "page" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function loadModule(name: string): Promise<EngineModule> {
  const loaded: unknown = await import(join(sourceRoot, name, "module.ts"));
  if (typeof loaded !== "object" || loaded === null || !("default" in loaded)) {
    throw new Error(`Module ${name} has no default export`);
  }
  return {
    manifest: parseManifest(loaded.default),
    readFile: (from) => readFileSync(join(sourceRoot, name, from), "utf8"),
  };
}

async function buildWithFixture(proxyContent: string) {
  const fixture: EngineModule = {
    manifest: parseManifest(
      defineModule({
        name: "proxy-fixture",
        version: "1.0.0",
        description: "Proxy fixture.",
        requires: ["web:app-router"],
        files: [{ from: "proxy.ts", to: "src/proxy.ts", target: "web", ownership: "managed" }],
      }),
    ),
    readFile: () => proxyContent,
  };
  const real = await Promise.all(["next", "next-intl"].map((name) => loadModule(name)));
  const available: EngineModule[] = [fixture, ...real];
  return buildProject({
    selection: ["next", "next-intl", "proxy-fixture"],
    available,
    answers: {},
    layout: "single",
    catalog: draftCatalog(),
    context: { now: new Date(0), random: () => 0.5, env: {} },
    registry: {
      name: "official",
      source: "registry",
      release: draftCatalog().release ?? "0.0.0",
      minCliVersion: "0.1.0",
    },
  });
}

describe("next-intl", () => {
  test.each(["single", "monorepo"] as const)(
    "gives client components the request locale's messages and lang (%s)",
    async (layout) => {
      const vfs = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      const tree = await renderLayout(String(vfs.read(`${directory}src/app/layout.tsx`)), {
        locale: "es",
        messages: { greeting: "Hola" },
      });
      expect(tree).toMatchObject({
        type: "html",
        props: {
          lang: "es",
          suppressHydrationWarning: true,
          children: {
            type: "body",
            props: {
              children: {
                type: "NextIntlClientProvider",
                props: {
                  locale: "es",
                  messages: { greeting: "Hola" },
                  children: { type: "Providers", props: { children: "page" } },
                },
              },
            },
          },
        },
      });
    },
  );

  test.each(["single", "monorepo"] as const)(
    "keeps next's html attributes, styles, metadata and Providers (%s)",
    async (layout) => {
      const directory = layout === "single" ? "" : "apps/web/";
      const path = `${directory}src/app/layout.tsx`;
      const original = String((await build(layout, ["next"])).read(path));
      const override = String((await build(layout)).read(path));
      const kept = [
        /<html lang=\S+ (.*?)>/,
        /^(.*\n)import "\.\.\/styles";$/m,
        /^export const metadata[\s\S]*?^\};$/m,
        /^import \{ Providers \} from .*$/m,
        /<Providers>\{children\}<\/Providers>/,
      ];
      for (const pattern of kept) {
        const match = pattern.exec(original);
        expect(match).not.toBeNull();
        expect(override).toContain(match?.[1] ?? match?.[0] ?? "");
      }
    },
  );

  test.each(["single", "monorepo"] as const)(
    "renders together with next-themes (%s)",
    async (layout) => {
      const vfs = await build(layout, [...base, "next-themes"]);
      const directory = layout === "single" ? "" : "apps/web/";
      expect(String(vfs.read(`${directory}src/app/layout.tsx`))).toContain(
        "NextIntlClientProvider",
      );
      const providers = String(vfs.read(`${directory}src/providers.tsx`));
      expect(providers).toContain("ThemeProvider");
      expect(providers).not.toContain("Intl");
    },
  );

  test.each(["single", "monorepo"] as const)(
    "writes its i18n files and replaces the proxy (%s)",
    async (layout) => {
      const vfs = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      for (const path of [
        "src/i18n/routing.ts",
        "src/i18n/messages.ts",
        "src/i18n/request.ts",
        "src/messages/en.json",
      ]) {
        expect(vfs.has(`${directory}${path}`)).toBe(true);
      }
      expect(String(vfs.read(`${directory}src/proxy.ts`))).toContain("accept-language");
    },
  );

  test.each(["single", "monorepo"] as const)(
    "contributes the plugin and no provider (%s)",
    async (layout) => {
      const vfs = await build(layout);
      const directory = layout === "single" ? "" : "apps/web/";
      const config = String(vfs.read(`${directory}next.config.ts`));
      expect(config).toContain('import createNextIntlPlugin from "next-intl/plugin"');
      expect(config).toContain('createNextIntlPlugin("./src/i18n/request.ts")');
      const providers = String(vfs.read(`${directory}src/providers.tsx`));
      expect(providers).not.toContain("intl");
      expect(providers).not.toContain("Intl");
      expect(vfs.has(`${directory}src/i18n/provider.tsx`)).toBe(false);
    },
  );

  test("places its dependency per Target", async () => {
    const single = packageSchema.parse(
      JSON.parse(String((await build("single")).read("package.json"))),
    );
    expect(single.dependencies).toMatchObject({ "next-intl": "^4.14.9" });
    const web = packageSchema.parse(
      JSON.parse(String((await build("monorepo")).read("apps/web/package.json"))),
    );
    expect(web.dependencies).toMatchObject({ "next-intl": "catalog:" });
  });

  test("appends the agents Region", async () => {
    expect(String((await build("single")).read("AGENTS.md"))).toContain(
      "aokit:begin next-intl:agents",
    );
  });

  test("only next-intl writes src/proxy.ts when another Module also writes it", async () => {
    const built = await buildWithFixture("export const fixtureProxy = true;\n");
    if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
    const proxy = String(built.plan.vfs.read("src/proxy.ts"));
    expect(proxy).toContain("accept-language");
    expect(proxy).not.toContain("fixtureProxy");
  });

  test("fails without a Next base, naming the missing requirement", async () => {
    const built = await buildSelection(["next-intl"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("next.plugins");
  });

  test("fails on a base without the Next Extension points", async () => {
    const built = await buildSelection(["vite-react", "next-intl"], "single");
    expect(built.ok).toBe(false);
  });
});
