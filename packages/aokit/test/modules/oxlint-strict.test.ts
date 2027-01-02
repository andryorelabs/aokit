import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import oxlintStrict from "../../../../registry-src/oxlint-strict/module.ts";
import viteReact from "../../../../registry-src/vite-react/module.ts";
import { buildSelection } from "./support/index.ts";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");

const oxlintConfigSchema = z.object({
  jsPlugins: z.array(z.unknown()),
  rules: z.record(z.string(), z.unknown()),
  overrides: z.array(
    z.object({ files: z.array(z.string()), rules: z.record(z.string(), z.unknown()).optional() }),
  ),
});

const packageSchema = z.object({
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const reportSchema = z.object({
  diagnostics: z.array(z.object({ code: z.string(), filename: z.string() })),
});

/**
 * Stands in for the `typescript-eslint` package, which aokit does not install: its two rules
 * report the same violations as their native twins.
 */
const typescriptEslintDouble = `const report = (type, message) => ({
  meta: { schema: false },
  create: (context) =>
    context.filename.endsWith("sample.ts")
      ? { [type]: (node) => context.report({ node, message }) }
      : {},
});

export default {
  plugin: {
    meta: { name: "typescript-eslint" },
    rules: {
      "no-unused-vars": report("VariableDeclarator", "unused"),
      "prefer-optional-chain": report("LogicalExpression", "chain"),
    },
  },
};
`;

function typescriptRange(manifest: unknown): string | undefined {
  return parseManifest(manifest).deps?.devDependencies?.typescript?.range;
}

async function build(layout: "single" | "monorepo", modules: readonly string[] = []) {
  const built = await buildSelection(["oxc", "oxlint-strict", ...modules], layout);
  if (!built.ok) throw new Error(built.error.message);
  return built;
}

type Render = Awaited<ReturnType<typeof build>>["plan"]["vfs"];

function readJson(vfs: Render, path: string): unknown {
  return JSON.parse(String(vfs.read(path)));
}

/**
 * Lints `sample.ts` in a scratch directory holding the render and a `typescript-eslint` double.
 */
async function lintRender(vfs: Render, source: string) {
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxlint-strict-"));
  try {
    const files = {
      ...Object.fromEntries(vfs.paths().map((path) => [path, vfs.read(path) ?? ""])),
      "tsconfig.json": JSON.stringify({
        compilerOptions: { strict: true, module: "preserve", noEmit: true },
        include: ["sample.ts"],
      }),
      "sample.ts": source,
      "node_modules/typescript-eslint/package.json": JSON.stringify({
        name: "typescript-eslint",
        type: "module",
        exports: "./index.js",
      }),
      "node_modules/typescript-eslint/index.d.ts":
        "declare const double: { plugin: { rules: Record<string, { create(context: unknown): unknown }> } };\nexport default double;\n",
      "node_modules/typescript-eslint/index.js": typescriptEslintDouble,
    };
    await Promise.all(
      Object.entries(files).map(async ([path, content]) => {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), content);
      }),
    );
    await Promise.all(
      [".bin", "typescript", "oxlint-tsgolint", "@oxlint-tsgolint"].map((name) =>
        symlink(join(repositoryRoot, "node_modules", name), join(directory, "node_modules", name)),
      ),
    );
    const oxlint = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
    const lint = Bun.spawn(
      [
        process.execPath,
        oxlint,
        "--type-aware",
        "-c",
        ".oxlintrc.json",
        "--format",
        "json",
        "sample.ts",
        "type-information.mjs",
        "typescript-eslint-plugin.mjs",
      ],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const output = await new Response(lint.stdout).text();
    await lint.exited;
    return reportSchema.parse(JSON.parse(output)).diagnostics;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("oxlint-strict", () => {
  test.each([
    ["single", ".", "./"],
    ["monorepo", "packages/config", "packages/config/"],
  ] as const)(
    "%s writes the jsPlugin files and dependencies to the config Target",
    async (layout, configDirectory, prefix) => {
      const { plan, lockfile } = await build(layout);
      const path = (file: string) => join(configDirectory, file);

      expect(plan.vfs.paths()).toContain(path("type-information.mjs"));
      expect(plan.vfs.paths()).toContain(path("typescript-eslint-plugin.mjs"));
      const config = oxlintConfigSchema.parse(readJson(plan.vfs, path(".oxlintrc.json")));
      expect(config.jsPlugins).toContainEqual({
        name: "typescript-js",
        specifier: "./typescript-eslint-plugin.mjs",
      });
      const packageJson = packageSchema.parse(readJson(plan.vfs, `${prefix}package.json`));
      const dependencies = Object.keys(packageJson.devDependencies ?? {});
      expect(dependencies).toContain("typescript");
      expect(dependencies).toContain("typescript-eslint");
      expect(lockfile.deps["typescript-eslint"]).toBeDefined();
    },
  );

  test("declares the same typescript range as the web bases", () => {
    expect(typescriptRange(oxlintStrict)).toBe("npm:@typescript/typescript6@6.0.2");
    expect(typescriptRange(oxlintStrict)).toBe(typescriptRange(viteReact));
  });

  test("adds 89 unicorn rules, 4 eslint rules and 1 import rule", async () => {
    const { plan } = await build("single");
    const config = oxlintConfigSchema.parse(readJson(plan.vfs, ".oxlintrc.json"));
    const baseline = oxlintConfigSchema.parse(
      JSON.parse(
        await Bun.file(join(repositoryRoot, "registry-src/oxc/files/oxlintrc.json")).text(),
      ),
    );
    const added = [config.rules, ...config.overrides.map((override) => override.rules ?? {})]
      .flatMap((rules) => Object.entries(rules))
      .filter(([id, level]) => !(id in baseline.rules) && level !== "off")
      .map(([id]) => id);
    const count = (scope: string) => added.filter((id) => id.startsWith(`${scope}/`)).length;

    expect({
      unicorn: count("unicorn"),
      eslint: count("eslint"),
      import: count("import"),
      "typescript-js": count("typescript-js"),
    }).toEqual({ unicorn: 89, eslint: 4, import: 1, "typescript-js": 2 });
  });

  test("typescript-js rules replace their native twins, and the shipped files lint clean", async () => {
    const { plan } = await build("single");

    const diagnostics = await lintRender(
      plan.vfs,
      "export function read(input: { name: string } | undefined) {\n  const unused = input && input.name;\n  return 1;\n}\n",
    );
    const inSample = diagnostics.filter((diagnostic) => diagnostic.filename === "sample.ts");

    expect(inSample.map((diagnostic) => diagnostic.code).toSorted()).toEqual([
      "typescript-js(no-unused-vars)",
      "typescript-js(prefer-optional-chain)",
    ]);
    expect(diagnostics.filter((diagnostic) => diagnostic.filename !== "sample.ts")).toEqual([]);
  });

  test("appends the agents Region", async () => {
    const { plan } = await build("single");

    expect(String(plan.vfs.read("AGENTS.md"))).toContain("## oxlint-strict");
  });

  test("requires a lint provider", async () => {
    const built = await buildSelection(["oxlint-strict"], "single");

    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.error.message).toContain('capability "lint"');
  });
});
