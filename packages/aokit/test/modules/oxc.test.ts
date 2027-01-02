import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import oxc from "../../../../registry-src/oxc/module.ts";
import type { EngineModule } from "../../src/engine/index.ts";
import { buildProject } from "../../src/pipeline/index.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const manifest = parseManifest(oxc);
const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const oxcSource = join(repositoryRoot, "registry-src", "oxc");

const syntheticPlugin = `export default {
  meta: { name: "synthetic" },
  rules: {
    "no-program": {
      create: (context) => ({
        Program: (node) => context.report({ node, message: "synthetic" }),
      }),
    },
  },
};
`;

const syntheticManifest = parseManifest({
  name: "synthetic-lint",
  version: "1.0.0",
  description: "Fixture Module that contributes to every lint Extension point.",
  requires: [
    "ext:lint.plugins@^1",
    "ext:lint.js-plugins@^1",
    "ext:lint.rules@^1",
    "ext:lint.overrides@^1",
  ],
  files: [{ from: "plugin.js", to: "synthetic-plugin.js", target: "config", ownership: "managed" }],
  ops: [
    { op: "mergeJson", extensionPoint: "lint.plugins", range: "^1", value: ["vitest"] },
    {
      op: "mergeJson",
      extensionPoint: "lint.js-plugins",
      range: "^1",
      value: ["./synthetic-plugin.js"],
    },
    {
      op: "mergeJson",
      extensionPoint: "lint.rules",
      range: "^1",
      value: { "synthetic/no-program": "error" },
    },
    {
      op: "mergeJson",
      extensionPoint: "lint.overrides",
      range: "^1",
      value: [{ files: ["**/*.ts"], rules: { "eslint/no-console": "error" } }],
    },
  ],
});

const oxlintConfigSchema = z.object({
  plugins: z.array(z.string()),
  jsPlugins: z.array(z.string()),
  rules: z.record(z.string(), z.unknown()),
  overrides: z.array(z.unknown()),
});

const reportSchema = z.object({
  diagnostics: z.array(z.object({ code: z.string(), filename: z.string() })),
});

async function buildWithContributor(layout: "single" | "monorepo") {
  const available: EngineModule[] = [
    { manifest, readFile: (from) => readFileSync(join(oxcSource, from), "utf8") },
    { manifest: syntheticManifest, readFile: () => syntheticPlugin },
  ];
  const built = await buildProject({
    selection: ["oxc", "synthetic-lint"],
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
  if (!built.ok) throw new Error(built.error.message);
  return built.plan.vfs;
}

/**
 * Writes a render, a tsconfig and one offending source to a scratch directory and runs the
 * installed Oxlint on it with the given config.
 */
async function lintRender(
  vfs: Awaited<ReturnType<typeof buildWithContributor>>,
  config: string,
): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxc-points-"));
  try {
    await Promise.all(
      vfs.paths().map(async (path) => {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), vfs.read(path) ?? "");
      }),
    );
    await symlink(join(repositoryRoot, "node_modules"), join(directory, "node_modules"), "dir");
    await writeFile(
      join(directory, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { strict: true, module: "preserve", noEmit: true } }),
    );
    await writeFile(join(directory, "sample.ts"), 'console.log("sample");\n');
    const oxlint = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
    const lint = Bun.spawn(
      [process.execPath, oxlint, "-c", config, "--format", "json", "sample.ts"],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const output = await new Response(lint.stdout).text();
    await lint.exited;
    return reportSchema.parse(JSON.parse(output)).diagnostics.map((diagnostic) => diagnostic.code);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function build(layout: "single" | "monorepo") {
  const built = await buildSelection(["oxc"], layout);
  if (!built.ok) throw new Error(built.error.message);
  return built;
}

function parsed(text: string | Uint8Array | undefined): unknown {
  return JSON.parse(String(text));
}

describe("oxc", () => {
  test("single writes both configs at the root with pinned deps and type-aware lint", async () => {
    const built = await build("single");
    expect(built.plan.vfs.paths()).toEqual([
      ".oxfmtrc.json",
      ".oxlintrc.json",
      "AGENTS.md",
      "CLAUDE.md",
      "oxlint-plugin.ts",
      "package.json",
    ]);
    expect(parsed(built.plan.vfs.read("package.json"))).toMatchObject({
      scripts: {
        lint: 'oxlint --type-aware --deny-warnings --ignore-pattern "**/node_modules/**" --ignore-pattern "**/generated/**" -c ./.oxlintrc.json',
      },
      devDependencies: { oxfmt: "0.75.0", oxlint: "1.92.0", "oxlint-tsgolint": "^7.0.2006" },
    });
    expect(built.lockfile.deps.oxlint).toMatchObject({ pinned: true });
    expect(built.lockfile.deps.oxfmt).toMatchObject({ pinned: true });
    expect(built.lockfile.deps["oxlint-tsgolint"]).not.toMatchObject({ pinned: true });
  });

  test("monorepo keeps the Oxfmt config at the root so it governs every package", async () => {
    const built = await build("monorepo");
    expect(built.plan.vfs.paths()).toEqual([
      ".oxfmtrc.json",
      "AGENTS.md",
      "CLAUDE.md",
      "package.json",
      "packages/config/.oxlintrc.json",
      "packages/config/oxlint-plugin.ts",
    ]);
    expect(parsed(built.plan.vfs.read("package.json"))).toMatchObject({
      scripts: {
        lint: 'oxlint --type-aware --deny-warnings --ignore-pattern "**/node_modules/**" --ignore-pattern "**/generated/**" -c packages/config/.oxlintrc.json',
      },
    });
  });

  test.each([
    ["single", "./.oxlintrc.json"],
    ["monorepo", "packages/config/.oxlintrc.json"],
  ] as const)("writes the four lint and format scripts (%s)", async (layout, config) => {
    const built = await build(layout);
    const flags = `--ignore-pattern "**/node_modules/**" --ignore-pattern "**/generated/**" -c ${config}`;
    expect(parsed(built.plan.vfs.read("package.json"))).toHaveProperty("scripts", {
      check: "bun run lint && bun run format:check",
      "ci:local": "bun install --frozen-lockfile && bun run check",
      fix: "bun run format:write && bun run lint:fix",
      lint: `oxlint --type-aware --deny-warnings ${flags}`,
      "lint:fix": `oxlint --type-aware --fix ${flags}`,
      "format:check": "oxfmt --check",
      "format:write": "oxfmt",
    });
  });

  test.each(["single", "monorepo"] as const)(
    "the Region names the four scripts and not the old format script (%s)",
    async (layout) => {
      const region = String((await build(layout)).plan.vfs.read("AGENTS.md"));
      for (const script of ["lint", "lint:fix", "format:check", "format:write"]) {
        expect(region).toContain(`\`bun run ${script}\``);
      }
      expect(region).not.toContain("`bun run format`");
    },
  );

  test("the Oxfmt config sorts imports in the standard group order", async () => {
    const built = await build("single");
    expect(parsed(built.plan.vfs.read(".oxfmtrc.json"))).toMatchObject({
      sortImports: {
        groups: ["builtin", "external", "internal", ["parent", "sibling", "index"], "unknown"],
        internalPattern: ["@/"],
        ignoreCase: true,
        newlinesBetween: true,
      },
    });
  });

  test("appends the agents Region", async () => {
    const built = await build("single");
    expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("aokit:begin oxc:agents");
  });

  test("declares the lint Extension points as json points and declares no conflicts", () => {
    expect(manifest.version).toBe("1.6.0");
    expect(manifest.conflicts).toEqual([]);
    const point = {
      version: "1.0.0",
      target: "config",
      kind: "json",
      file: ".oxlintrc.json",
    } as const;
    expect(manifest.extensionPoints).toEqual([
      { ...point, name: "lint.ignores", anchor: "/ignorePatterns" },
      { ...point, name: "lint.plugins", anchor: "/plugins" },
      { ...point, name: "lint.js-plugins", anchor: "/jsPlugins" },
      { ...point, name: "lint.rules", anchor: "/rules" },
      { ...point, name: "lint.overrides", anchor: "/overrides" },
    ]);
  });

  test.each(["single", "monorepo"] as const)(
    "leaves the Oxlint config untouched when nothing contributes (%s)",
    async (layout) => {
      const config = layout === "single" ? ".oxlintrc.json" : "packages/config/.oxlintrc.json";
      expect(String((await build(layout)).plan.vfs.read(config))).toBe(
        readFileSync(join(oxcSource, "files", "oxlintrc.json"), "utf8"),
      );
    },
  );

  test.each([
    ["single", ".oxlintrc.json"],
    ["monorepo", "packages/config/.oxlintrc.json"],
  ] as const)(
    "a Module contributes to the four points and Oxlint accepts the result (%s)",
    async (layout, config) => {
      const vfs = await buildWithContributor(layout);
      const merged = oxlintConfigSchema.parse(parsed(vfs.read(config)));
      expect(merged.plugins).toContain("vitest");
      expect(merged.jsPlugins).toEqual(["./oxlint-plugin.ts", "./synthetic-plugin.js"]);
      expect(merged.rules).toHaveProperty(["synthetic/no-program"], "error");
      expect(merged.rules).toHaveProperty(["typescript/await-thenable"], "error");
      expect(merged.overrides).toHaveLength(2);
      expect(merged.overrides.at(-1)).toEqual({
        files: ["**/*.ts"],
        rules: { "eslint/no-console": "error" },
      });

      const codes = await lintRender(vfs, config);
      expect(codes).toContain("synthetic(no-program)");
      expect(codes).toContain("eslint(no-console)");
    },
  );
});
