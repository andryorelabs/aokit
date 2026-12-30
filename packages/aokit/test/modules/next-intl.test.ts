import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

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

const proxySchema = z.object({
  proxy: z.custom<(request: Request) => Promise<Response>>((value) => typeof value === "function"),
});

const nextServerStub = `export const NextResponse = {
  next: (init) => new Response("page", {
    headers: { "x-forwarded-cookie": init.request.headers.get("cookie") ?? "" },
  }),
};`;

/**
 * Sends one request through the rendered proxy, with `next/server` stubbed.
 */
async function runProxy(
  layout: "single" | "monorepo",
  headers: Record<string, string>,
  locales: readonly string[] = ["en"],
) {
  const vfs = await build(layout);
  const root = await mkdtemp(join(tmpdir(), "aokit-proxy-"));
  const files: (readonly [string, string])[] = [
    ...vfs.paths().map((path) => {
      const content = String(vfs.read(path));
      return [
        path,
        path.endsWith("src/i18n/routing.ts")
          ? content.replace('["en"]', JSON.stringify(locales))
          : content,
      ] as const;
    }),
    ["node_modules/next/package.json", '{ "exports": { "./server": "./server.js" } }'],
    ["node_modules/next/server.js", nextServerStub],
  ];
  try {
    await Promise.all(
      files.map(async ([path, content]) => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }),
    );
    const directory = layout === "single" ? "" : "apps/web";
    const loaded: unknown = await import(join(root, directory, "src/proxy.ts"));
    const response = await proxySchema
      .parse(loaded)
      .proxy(new Request("http://app.test/", { headers }));
    return {
      setCookies: response.headers.getSetCookie(),
      forwardedCookie: response.headers.get("x-forwarded-cookie"),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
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

  test.each(["single", "monorepo"] as const)("writes its i18n files (%s)", async (layout) => {
    const vfs = await build(layout);
    const directory = layout === "single" ? "" : "apps/web/";
    for (const path of [
      "src/i18n/routing.ts",
      "src/i18n/messages.ts",
      "src/i18n/request.ts",
      "src/i18n/locale-step.ts",
      "src/messages/en.json",
    ]) {
      expect(vfs.has(`${directory}${path}`)).toBe(true);
    }
  });

  test.each(["single", "monorepo"] as const)(
    "sets the locale cookie on a first visit, on the response and the forwarded request (%s)",
    async (layout) => {
      const result = await runProxy(layout, { "accept-language": "en-US,en;q=0.9" });
      expect(result).toEqual({
        setCookies: ["NEXT_LOCALE=en; Path=/; SameSite=Lax"],
        forwardedCookie: "NEXT_LOCALE=en",
      });
    },
  );

  test("negotiates a supported locale other than the default", async () => {
    const result = await runProxy("single", { "accept-language": "es-MX,es;q=0.9" }, ["en", "es"]);
    expect(result).toEqual({
      setCookies: ["NEXT_LOCALE=es; Path=/; SameSite=Lax"],
      forwardedCookie: "NEXT_LOCALE=es",
    });
  });

  test("keeps unrelated cookies in the forwarded request", async () => {
    const result = await runProxy("single", { cookie: "theme=dark", "accept-language": "en" });
    expect(result).toEqual({
      setCookies: ["NEXT_LOCALE=en; Path=/; SameSite=Lax"],
      forwardedCookie: "theme=dark; NEXT_LOCALE=en",
    });
  });

  test.each([
    ["an unsupported language", { "accept-language": "fr-FR,fr;q=0.9" }],
    ["no Accept-Language", {}],
  ] as const)("falls back to the default locale for %s", async (_name, headers) => {
    const result = await runProxy("single", headers);
    expect(result.forwardedCookie).toBe("NEXT_LOCALE=en");
    expect(result.setCookies).toEqual(["NEXT_LOCALE=en; Path=/; SameSite=Lax"]);
  });

  test("changes nothing when the locale cookie exists", async () => {
    const result = await runProxy("single", {
      cookie: "theme=dark; NEXT_LOCALE=en",
      "accept-language": "en",
    });
    expect(result).toEqual({
      setCookies: [],
      forwardedCookie: "theme=dark; NEXT_LOCALE=en",
    });
  });

  test("does not mistake a similarly named cookie for the locale cookie", async () => {
    const result = await runProxy("single", { cookie: "OLD_NEXT_LOCALE=en" });
    expect(result.forwardedCookie).toBe("OLD_NEXT_LOCALE=en; NEXT_LOCALE=en");
  });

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
    expect(single.dependencies).toMatchObject({ "next-intl": "^4.17.5" });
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

  test.each(["single", "monorepo"] as const)(
    "registers its step in next's proxy chain instead of owning the proxy (%s)",
    async (layout) => {
      const directory = layout === "single" ? "" : "apps/web/";
      const proxy = String((await build(layout)).read(`${directory}src/proxy.ts`));
      expect(proxy).toContain('import { localeStep } from "./i18n/locale-step"');
      expect(proxy).toMatch(/proxySteps: ProxyStep\[\] = \[\s*localeStep,?\s*\]/);
    },
  );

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
