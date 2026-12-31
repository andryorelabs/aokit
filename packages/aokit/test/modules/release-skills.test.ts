import { describe, expect, test } from "bun:test";

import { mergeProject } from "../../src/merge/index.ts";
import { createMerger } from "../../src/merger/index.ts";
import { driftOf, lockfileOf, vfsOf } from "../merge/harness.ts";
import { buildSelection } from "./support/index.ts";

describe("release-skills", () => {
  test.each(["single", "monorepo"] as const)(
    "writes the cut-release and add-adr skills and the agents Region (%s)",
    async (layout) => {
      const built = await buildSelection(["release-skills", "adr-docs"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const paths = built.plan.vfs.paths();
      expect(paths).toContain(".claude/skills/cut-release/SKILL.md");
      expect(paths).toContain(".claude/skills/add-adr/SKILL.md");
      expect(String(built.plan.vfs.read(".claude/skills/cut-release/SKILL.md"))).toStartWith(
        "---\nname: cut-release",
      );
      expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## release-skills");
    },
  );

  test.each(["single", "monorepo"] as const)(
    "seeds a changelog with an Unreleased section at the root (%s)",
    async (layout) => {
      const built = await buildSelection(["release-skills"], layout);
      if (!built.ok) throw new Error(built.error.message);
      expect(String(built.plan.vfs.read("CHANGELOG.md"))).toContain("\n## [Unreleased]\n");
      expect(built.plan.vfs.get("CHANGELOG.md")?.ownership).toBe("seed");
    },
  );

  test("adding the Module keeps a changelog the user already has", async () => {
    const built = await buildSelection(["release-skills"], "single");
    if (!built.ok) throw new Error(built.error.message);
    const result = await mergeProject({
      base: vfsOf({}),
      next: built,
      readUser: (path) => Promise.resolve(path === "CHANGELOG.md" ? "# Mine\n" : undefined),
      lockfile: lockfileOf({}),
      merger: createMerger(),
      driftOf,
    });
    expect(result.plan.changes.map((change) => change.path)).not.toContain("CHANGELOG.md");
    expect(result.conflicts).toEqual([]);
  });

  test("uses the release script only when the Project has one", async () => {
    const built = await buildSelection(["release-skills"], "single");
    if (!built.ok) throw new Error(built.error.message);
    const skill = String(built.plan.vfs.read(".claude/skills/cut-release/SKILL.md"));
    expect(skill).toContain("If `package.json` has a `release` script");
    expect(skill).toContain("otherwise edit the `version` field");
    expect(skill).toContain("whichever of the `check`, `typecheck`, `lint` and `test` scripts");
  });
});

describe("release-skills documentation", () => {
  test.each(["single", "monorepo"] as const)(
    "seeds the how-to index and runbook, with no index entry without adr-docs (%s)",
    async (layout) => {
      const built = await buildSelection(["release-skills"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const { vfs } = built.plan;
      expect(String(vfs.read("docs/how-to/README.md"))).toContain("](cut-a-release.md)");
      expect(vfs.get("docs/how-to/README.md")?.ownership).toBe("seed");
      expect(String(vfs.read("docs/how-to/cut-a-release.md"))).toContain("# Cut a release");
      expect(vfs.get("docs/how-to/cut-a-release.md")?.ownership).toBe("seed");
      expect(vfs.paths()).not.toContain("docs/README.md");
    },
  );
});
