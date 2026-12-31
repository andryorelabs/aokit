import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { findUnreachableDocs } from "../../../../registry-src/adr-docs/files/scripts/docs-index.ts";
import { mergeProject } from "../../src/merge/index.ts";
import { createMerger } from "../../src/merger/index.ts";
import { driftOf, lockfileOf, vfsOf } from "../merge/harness.ts";
import { buildSelection } from "./support/index.ts";

const adrPaths = [
  ".claude/skills/add-adr/SKILL.md",
  "GLOSSARY.md",
  "docs/adr/0000-template.md",
  "docs/adr/README.md",
];

describe("adr-docs", () => {
  test.each(["single", "monorepo"] as const)(
    "writes the ADR index, template, glossary, skill and agents Region (%s)",
    async (layout) => {
      const built = await buildSelection(["adr-docs"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const paths = built.plan.vfs.paths();
      for (const path of adrPaths) expect(paths).toContain(path);
      expect(String(built.plan.vfs.read(".claude/skills/add-adr/SKILL.md"))).toStartWith(
        "---\nname: add-adr",
      );
      expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## adr-docs");
    },
  );
});

describe("adr-docs test variants", () => {
  test.each([
    ["bun-test", 'from "bun:test"'],
    ["vitest", 'from "vitest"'],
  ])("renders only the %s variant", async (runner, expected) => {
    const built = await buildSelection(["adr-docs", runner], "single");
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    expect(vfs.paths()).toContain("tests/support/adr-problems.ts");
    expect(String(vfs.read("tests/adr-docs.test.ts"))).toContain(expected);
  });

  test("renders no test without a runner", async () => {
    const built = await buildSelection(["adr-docs"], "single");
    if (!built.ok) throw new Error(built.error.message);
    expect(built.plan.vfs.paths().filter((path) => path.startsWith("tests/"))).toEqual([]);
  });
});

describe("adr-docs rename from 1.0.x", () => {
  const moduleDirectory = join(import.meta.dir, "..", "..", "..", "..", "registry-src", "adr-docs");

  test("renames the old skill path through renames.json", () => {
    const renames: unknown = JSON.parse(
      readFileSync(join(moduleDirectory, "renames.json"), "utf8"),
    );
    expect(renames).toEqual({ ".claude/skills/adr/SKILL.md": ".claude/skills/add-adr/SKILL.md" });
  });

  test("ships no migration that could delete an edited skill", () => {
    expect(existsSync(join(moduleDirectory, "migrations"))).toBe(false);
  });
});

async function render(modules: readonly string[], layout: "single" | "monorepo") {
  const built = await buildSelection(modules, layout);
  if (!built.ok) throw new Error(built.error.message);
  return built;
}

function unreachable(built: Awaited<ReturnType<typeof render>>): string[] {
  const { vfs } = built.plan;
  return findUnreachableDocs(
    Object.fromEntries(
      vfs
        .paths()
        .filter((path) => path.startsWith("docs/"))
        .map((path) => [path.slice("docs/".length), String(vfs.read(path))]),
    ),
  );
}

describe("adr-docs documentation index", () => {
  test.each(["single", "monorepo"] as const)(
    "ships the index, the check and its script, with no orphan (%s)",
    async (layout) => {
      const built = await render(["adr-docs"], layout);
      const { vfs } = built.plan;
      expect(vfs.paths()).toContain("scripts/docs/docs-index.ts");
      expect(vfs.paths()).toContain("scripts/docs/tsconfig.json");
      expect(vfs.get("docs/README.md")?.ownership).toBe("managed");
      expect(unreachable(built)).toEqual([]);
      const manifest = String(vfs.read("package.json"));
      expect(manifest).toContain('"lint:docs-index": "bun scripts/docs/docs-index.ts"');
      expect(manifest).toContain("bun run lint:docs-index");
      expect(manifest).toContain('"@types/bun"');
    },
  );

  test.each(["single", "monorepo"] as const)(
    "indexes the release how-to guides in the docs.index Region (%s)",
    async (layout) => {
      const built = await render(["adr-docs", "release-skills"], layout);
      const index = String(built.plan.vfs.read("docs/README.md"));
      expect(index).toContain("<!-- aokit:begin release-skills:docs-index -->");
      expect(index).toContain("](how-to/README.md)");
      expect(unreachable(built)).toEqual([]);
    },
  );

  test("keeps owner text when a later update changes the Region", async () => {
    const base = await render(["adr-docs"], "single");
    const next = await render(["adr-docs", "release-skills"], "single");
    const rendered = String(base.plan.vfs.read("docs/README.md"));
    const owned = rendered.replace("# Documentation index\n", "# Documentation index\n\nMine.\n");
    const result = await mergeProject({
      base: vfsOf({ "docs/README.md": rendered }),
      next,
      readUser: (path) => Promise.resolve(path === "docs/README.md" ? owned : undefined),
      lockfile: lockfileOf({ "docs/README.md": rendered }),
      merger: createMerger(),
      driftOf,
    });
    expect(result.conflicts).toEqual([]);
    const written = result.plan.changes.find((change) => change.path === "docs/README.md");
    expect(JSON.stringify(written)).toContain("Mine.");
    expect(JSON.stringify(written)).toContain("how-to/README.md");
  });
});
