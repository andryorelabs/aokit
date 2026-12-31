import { describe, expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import oxc from "../../../../registry-src/oxc/module.ts";
import { buildSelection } from "./support/index.ts";

const manifest = parseManifest(oxc);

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

  test("declares lint.ignores as a json point and declares no conflicts", () => {
    expect(manifest.version).toBe("1.4.0");
    expect(manifest.conflicts).toEqual([]);
    expect(manifest.extensionPoints).toEqual([
      {
        name: "lint.ignores",
        version: "1.0.0",
        target: "config",
        kind: "json",
        anchor: "/ignorePatterns",
        file: ".oxlintrc.json",
      },
    ]);
  });
});
