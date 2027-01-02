import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";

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

const referenceSchema = z.array(
  z.object({
    rule: z.string(),
    owner: z.string().optional(),
    options: z.array(z.unknown()).optional(),
    reason: z.string().optional(),
  }),
);

async function unicornJsReference() {
  const path = join(repositoryRoot, "tools/lint-parity/reference.json");
  const reference = referenceSchema.parse(await Bun.file(path).json());
  return reference.filter((entry) => entry.rule.startsWith("unicorn-js/"));
}

/**
 * Stands in for the `eslint-plugin-unicorn` package: every rule the config names exists and
 * reports nothing, except `expiring-todo-comments`. That one reads a type through a proxy that
 * overrides `context.sourceCode`, as the real rule does.
 */
function unicornDouble(vfs: Render): string {
  const config = oxlintConfigSchema.parse(readJson(vfs, ".oxlintrc.json"));
  const names = Object.keys(config.rules)
    .filter((id) => id.startsWith("unicorn-js/"))
    .map((id) => id.slice("unicorn-js/".length));
  return `const rule = { meta: { schema: false }, create: () => ({}) };

const typed = {
  meta: { schema: false },
  create: (context) => {
    const sourceCode = Object.create(context.sourceCode);
    const proxy = new Proxy(context, {
      get: (target, property, receiver) =>
        property === "sourceCode" ? sourceCode : Reflect.get(target, property, receiver),
    });
    return {
      VariableDeclarator: (node) => {
        const { parserServices } = proxy.sourceCode;
        if (!context.filename.endsWith("sample.ts")) return;
        const { flags } = parserServices.getTypeAtLocation(node.id);
        context.report({ node, message: String(flags) });
      },
    };
  },
};

export default {
  meta: { name: "eslint-plugin-unicorn" },
  rules: {
    ...Object.fromEntries(${JSON.stringify(names)}.map((name) => [name, rule])),
    "expiring-todo-comments": typed,
  },
};
`;
}

/** The native `unicorn` rules Oxlint runs for the render, category defaults included. */
async function nativeUnicornRules(vfs: Render): Promise<string[]> {
  const config = z
    .object({
      plugins: z.unknown(),
      categories: z.unknown(),
      rules: z.record(z.string(), z.unknown()),
    })
    .parse(readJson(vfs, ".oxlintrc.json"));
  const rules = Object.entries(config.rules).filter(([id]) => id.startsWith("unicorn/"));
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxlint-strict-native-"));
  try {
    await writeFile(
      join(directory, ".oxlintrc.json"),
      JSON.stringify({
        plugins: config.plugins,
        categories: config.categories,
        rules: Object.fromEntries(rules),
      }),
    );
    const oxlint = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
    const printed = Bun.spawnSync(
      [process.execPath, oxlint, "-c", ".oxlintrc.json", "--print-config"],
      { cwd: directory },
    );
    const resolved = z
      .object({ rules: z.record(z.string(), z.unknown()) })
      .parse(JSON.parse(printed.stdout.toString()));
    return Object.entries(resolved.rules)
      .filter(([id, level]) => id.startsWith("unicorn/") && level !== "allow")
      .map(([id]) => id.slice("unicorn/".length));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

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
      "node_modules/eslint-plugin-unicorn/package.json": JSON.stringify({
        name: "eslint-plugin-unicorn",
        type: "module",
        exports: "./index.js",
      }),
      "node_modules/eslint-plugin-unicorn/index.d.ts":
        "declare const double: { rules: Record<string, { create(context: unknown): unknown }> };\nexport default double;\n",
      "node_modules/eslint-plugin-unicorn/index.js": unicornDouble(vfs),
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
        "unicorn-plugin.mjs",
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
    ["single", "."],
    ["monorepo", "packages/config"],
  ] as const)(
    "%s writes the jsPlugin files to the config Target and installs their dependencies at the root",
    async (layout, configDirectory) => {
      const { plan, lockfile } = await build(layout);
      const path = (file: string) => posix.join(configDirectory, file);

      expect(plan.vfs.paths()).toContain(path("type-information.mjs"));
      expect(plan.vfs.paths()).toContain(path("typescript-eslint-plugin.mjs"));
      expect(plan.vfs.paths()).toContain(path("unicorn-plugin.mjs"));
      const config = oxlintConfigSchema.parse(readJson(plan.vfs, path(".oxlintrc.json")));
      expect(config.jsPlugins).toContainEqual({
        name: "typescript-js",
        specifier: "./typescript-eslint-plugin.mjs",
      });
      expect(config.jsPlugins).toContainEqual({
        name: "unicorn-js",
        specifier: "./unicorn-plugin.mjs",
      });
      expect(String(plan.vfs.read(path("unicorn-plugin.mjs")))).toContain(
        "export default withTypeInformation(unicorn);",
      );
      const packageJson = packageSchema.parse(readJson(plan.vfs, "package.json"));
      const dependencies = Object.keys(packageJson.devDependencies ?? {});
      expect(dependencies).toContain("typescript");
      expect(dependencies).toContain("typescript-eslint");
      expect(lockfile.deps["typescript-eslint"]).toBeDefined();
      expect(packageJson.devDependencies?.["eslint-plugin-unicorn"]).toBe("^79.0.0");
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

  test("enables the reference's unicorn-js rules that the Catalog's major has", async () => {
    const { plan } = await build("single");
    const config = oxlintConfigSchema.parse(readJson(plan.vfs, ".oxlintrc.json"));
    const reference = await unicornJsReference();
    const expected = Object.fromEntries(
      reference
        .filter((entry) => entry.owner === "oxlint-strict")
        .map((entry) => [
          entry.rule,
          entry.options === undefined ? "error" : ["error", ...entry.options],
        ]),
    );

    expect(
      Object.fromEntries(
        Object.entries(config.rules).filter(([id]) => id.startsWith("unicorn-js/")),
      ),
    ).toEqual(expected);
    expect(Object.keys(expected)).toHaveLength(212);
  });

  test("names the version that each unicorn-js rule left out needs", async () => {
    const leftOut = (await unicornJsReference()).filter((entry) => entry.owner === undefined);

    expect(leftOut.map((entry) => entry.rule)).toEqual([
      "unicorn-js/prefer-options-parameter",
      "unicorn-js/prefer-regexp-exec",
      "unicorn-js/require-spread-parentheses",
    ]);
    for (const entry of leftOut) expect(entry.reason).toContain("needs eslint-plugin-unicorn 80");
  });

  test("runs no rule both as unicorn/ and as unicorn-js/", async () => {
    const { plan } = await build("single");
    const config = oxlintConfigSchema.parse(readJson(plan.vfs, ".oxlintrc.json"));
    const native = await nativeUnicornRules(plan.vfs);

    expect(native.length).toBeGreaterThan(89);
    expect(native.filter((name) => `unicorn-js/${name}` in config.rules)).toEqual([]);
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
      "unicorn-js(expiring-todo-comments)",
    ]);
    expect(diagnostics.filter((diagnostic) => diagnostic.filename !== "sample.ts")).toEqual([]);
  });

  test.each([
    ["single", ".oxlintrc.json"],
    ["monorepo", "packages/config/.oxlintrc.json"],
  ] as const)(
    "%s keeps the unicorn-js rules off the shipped files that cannot follow them",
    async (layout, oxlintrc) => {
      const { plan } = await build(layout);
      const config = oxlintConfigSchema
        .extend({ ignorePatterns: z.array(z.string()) })
        .parse(readJson(plan.vfs, oxlintrc));

      expect(config.ignorePatterns).toContain("**/oxlint-plugin.ts");
      expect(config.ignorePatterns).toContain("**/type-information.mjs");
      expect(config.overrides).toContainEqual({
        files: ["**/src/main.tsx"],
        rules: { "unicorn-js/prefer-global-this": "off" },
      });
      expect(config.overrides).toContainEqual({
        files: ["**/*.astro"],
        rules: {
          "unicorn-js/name-replacements": [
            "error",
            { allowList: { generateStaticParams: true, docs: true, Props: true } },
          ],
        },
      });
    },
  );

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
