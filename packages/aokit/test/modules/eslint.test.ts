import { expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import eslint from "../../../../registry-src/eslint/module.ts";
import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const lintConfigSchema = z.object({ ignorePatterns: z.array(z.string()) });

test.each([
  ["single", ".oxlintrc.json"],
  ["monorepo", "packages/config/.oxlintrc.json"],
] as const)(
  "eslint next to oxc writes its config, script and ignores (%s)",
  async (layout, oxlintrc) => {
    const built = await buildSelection(["oxc", "eslint"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    expect(manifest.scripts["lint:eslint"]).toBe("eslint .");
    expect(manifest.scripts.lint).toContain("oxlint");
    expect(manifest.devDependencies.eslint).toBe("^10.14.0");
    expect(manifest.devDependencies["typescript-eslint"]).toBe("^8.72.1");
    expect(manifest.devDependencies["eslint-plugin-astro"]).toBe("^3.2.1");
    expect(built.plan.vfs.has("eslint.config.mjs")).toBe(true);
    const config = lintConfigSchema.parse(JSON.parse(String(built.plan.vfs.read(oxlintrc))));
    expect(config.ignorePatterns).toContain(".astro/**");
    expect(config.ignorePatterns).toContain("**/eslint.config.mjs");
    expect(config.ignorePatterns).toContain("dist/**");
  },
);

test("eslint appends its agents Region", async () => {
  const built = await buildSelection(["oxc", "eslint"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin eslint:agents");
  expect(agents).toContain("## eslint");
});

test("selecting eslint without a lint provider fails resolution", async () => {
  const built = await buildSelection(["eslint"], "single");
  expect(built.ok).toBe(false);
});

test.each(["single", "monorepo"] as const)(
  "eslint adds unicorn, jsdoc and eslint-comments to its config and deps (%s)",
  async (layout) => {
    const built = await buildSelection(["oxc", "eslint"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    expect(manifest.devDependencies).toMatchObject({
      "eslint-plugin-unicorn": "^79.0.0",
      "eslint-plugin-jsdoc": "^65.4.5",
      "@eslint-community/eslint-plugin-eslint-comments": "^4.8.1",
    });
    const config = String(built.plan.vfs.read("eslint.config.mjs"));
    expect(config).toContain("unicorn.configs.recommended");
    expect(config).toContain('jsdocConfigs["flat/recommended-typescript"]');
    expect(config).toContain("eslintComments.recommended");
    expect(config).toContain("aokit:begin eslint:configs");
  },
);

test.each([
  ["single", "oxlint-plugin.ts", "vite.config.ts"],
  ["monorepo", "packages/config/oxlint-plugin.ts", "apps/web/vite.config.ts"],
] as const)(
  "eslint parses the shipped files that no tsconfig covers (%s)",
  async (layout, plugin, appConfig) => {
    const built = await buildSelection(["vite-react", "oxc", "eslint"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const config = String(built.plan.vfs.read("eslint.config.mjs"));
    const list = /allowDefaultProject: (?<patterns>\[[^\]]*\])/u.exec(config)?.groups?.patterns;
    const patterns = z
      .array(z.string())
      .parse(JSON.parse(list?.replace(/,\s*\]$/u, "]") ?? "null"));

    for (const file of [plugin, appConfig]) {
      expect(built.plan.vfs.has(file)).toBe(true);
      expect(patterns.some((pattern) => new Bun.Glob(pattern).match(file))).toBe(true);
    }
  },
);

test("eslint ships no block comment that unicorn would rewrite over several lines", async () => {
  const built = await buildSelection(["oxc", "eslint"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const shipped = [
    "eslint.config.mjs",
    "scripts/parity/diff.ts",
    "scripts/parity/linters.ts",
    "scripts/parity/parity-lint.ts",
  ];

  for (const file of shipped) {
    expect(String(built.plan.vfs.read(file))).not.toMatch(/^[ \t]*\/\*\*.*\*\/$/mu);
  }
});

test("eslint declares the eslint.configs region Extension point", () => {
  expect(parseManifest(eslint).extensionPoints).toEqual([
    {
      name: "eslint.configs",
      version: "1.0.0",
      target: "root",
      kind: "region",
      anchor: "configs",
      file: "eslint.config.mjs",
    },
  ]);
});

test.each([
  ["single", "./.oxlintrc.json"],
  ["monorepo", "packages/config/.oxlintrc.json"],
] as const)("eslint ships parity:lint and keeps it out of check (%s)", async (layout, config) => {
  const built = await buildSelection(["oxc", "eslint"], layout);
  if (!built.ok) throw new Error(built.error.message);
  const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
  expect(manifest.scripts["parity:lint"]).toBe(`bun scripts/parity/parity-lint.ts ${config}`);
  expect(manifest.scripts.check).toContain("lint:eslint");
  expect(manifest.scripts.check).not.toContain("parity");
  expect(built.plan.vfs.has("scripts/parity/parity-lint.ts")).toBe(true);
  expect(built.plan.vfs.has("scripts/parity/linters.ts")).toBe(true);
  expect(built.plan.vfs.has("scripts/parity/diff.ts")).toBe(true);
  expect(String(built.plan.vfs.read("parity/accepted.json")).trim()).toBe("[]");
});
