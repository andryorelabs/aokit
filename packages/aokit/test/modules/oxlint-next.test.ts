import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

type Layout = "single" | "monorepo";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const oxlint = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
const selection = ["next", "oxc", "oxlint-next"] as const;
const configPaths = {
  single: ".oxlintrc.json",
  monorepo: "packages/config/.oxlintrc.json",
} as const;

const errorRules = [
  "inline-script-id",
  "no-assign-module-variable",
  "no-document-import-in-page",
  "no-duplicate-head",
  "no-head-import-in-document",
  "no-html-link-for-pages",
  "no-script-component-in-head",
  "no-sync-scripts",
];

const warnRules = [
  "google-font-display",
  "google-font-preconnect",
  "next-script-for-ga",
  "no-async-client-component",
  "no-before-interactive-script-outside-document",
  "no-css-tags",
  "no-head-element",
  "no-img-element",
  "no-page-custom-font",
  "no-styled-jsx-in-document",
  "no-title-in-document-head",
  "no-typos",
  "no-unwanted-polyfillio",
];

const nativeRules: Record<string, string> = Object.fromEntries([
  ...errorRules.map((rule) => [`nextjs/${rule}`, "error"] as const),
  ...warnRules.map((rule) => [`nextjs/${rule}`, "warn"] as const),
]);

const jsPluginRule = "next-js/no-location-assign-relative-destination";
const jsPlugin = { name: "next-js", specifier: "@next/eslint-plugin-next" };

const stubPlugin = `const rule = {
  create: (context) => ({ Program: (node) => context.report({ node, message: "stub" }) }),
};
export default { meta: { name: "stub" }, rules: { "no-location-assign-relative-destination": rule } };
`;

const configSchema = z.object({
  plugins: z.array(z.string()),
  jsPlugins: z.array(z.unknown()),
  rules: z.record(z.string(), z.unknown()),
});

const packageSchema = z.object({
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const reportSchema = z.object({ diagnostics: z.array(z.object({ code: z.string() })) });

const printedSchema = z.object({ rules: z.record(z.string(), z.unknown()) });

async function build(layout: Layout) {
  const built = await buildSelection(selection, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

function parsed(text: string | Uint8Array | undefined): unknown {
  return JSON.parse(String(text));
}

async function runOxlint(layout: Layout, args: readonly string[]): Promise<string> {
  const vfs = await build(layout);
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxlint-next-"));
  try {
    const files = new Map<string, string | Uint8Array>(
      vfs.paths().map((path) => [path, vfs.read(path) ?? ""]),
    );
    const pluginRoot = `node_modules/${jsPlugin.specifier}`;
    files.set(`${pluginRoot}/package.json`, '{"type":"module","main":"index.js"}');
    files.set(`${pluginRoot}/index.js`, stubPlugin);
    files.set(
      "sample.jsx",
      `export function Sample() {
  return <script src="https://example.com/sample.js" />;
}
`,
    );
    await Promise.all(
      [...files].map(async ([path, content]) => {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), content);
      }),
    );
    await symlink(
      join(repositoryRoot, "node_modules", ".bin"),
      join(directory, "node_modules", ".bin"),
      "dir",
    );
    const lint = Bun.spawn(
      [process.execPath, oxlint, "-c", configPaths[layout], ...args, "sample.jsx"],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const output = await new Response(lint.stdout).text();
    await lint.exited;
    return output;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("oxlint-next", () => {
  test.each(["single", "monorepo"] as const)(
    "contributes the reference rules and the next-js alias (%s)",
    async (layout) => {
      const config = configSchema.parse(parsed((await build(layout)).read(configPaths[layout])));
      expect(Object.keys(nativeRules)).toHaveLength(21);
      expect(config.plugins).toContain("nextjs");
      expect(config.jsPlugins).toContainEqual(jsPlugin);
      expect(config.rules).toMatchObject({ ...nativeRules, [jsPluginRule]: "warn" });
    },
  );

  test.each(["single", "monorepo"] as const)(
    "the installed Oxlint enables exactly the reference Next rules (%s)",
    async (layout) => {
      const { rules } = printedSchema.parse(
        JSON.parse(await runOxlint(layout, ["--print-config"])),
      );
      const enabled = Object.entries(rules)
        .filter(([rule, severity]) => rule.startsWith("nextjs/") && severity !== "allow")
        .map(([rule]) => rule);
      expect(enabled.toSorted()).toEqual(Object.keys(nativeRules).toSorted());
    },
  );

  test.each(["single", "monorepo"] as const)(
    "the installed Oxlint reports a synchronous script and the next-js rule (%s)",
    async (layout) => {
      const codes = reportSchema
        .parse(JSON.parse(await runOxlint(layout, ["--format", "json"])))
        .diagnostics.map((diagnostic) => diagnostic.code);
      expect(codes).toContain("next(no-sync-scripts)");
      expect(codes).toContain("next-js(no-location-assign-relative-destination)");
    },
  );

  test.each(["single", "monorepo"] as const)(
    "places the Next ESLint plugin at the root and appends the Region (%s)",
    async (layout) => {
      const vfs = await build(layout);
      const manifest = packageSchema.parse(parsed(vfs.read("package.json")));
      expect(manifest.devDependencies).toMatchObject({ "@next/eslint-plugin-next": "^16.5.3" });
      expect(String(vfs.read("AGENTS.md"))).toContain("aokit:begin oxlint-next:agents");
    },
  );

  test("fails without the App Router, naming web:app-router", async () => {
    const built = await buildSelection(["vite-react", "oxc", "oxlint-next"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("web:app-router");
  });

  test("fails without oxc, naming the lint Extension point", async () => {
    const built = await buildSelection(["next", "oxlint-next"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("lint.");
  });
});
