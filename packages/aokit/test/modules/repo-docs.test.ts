import { describe, expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import githubCi from "../../../../registry-src/github-ci/module.ts";
import manifest from "../../../../registry-src/repo-docs/module.ts";
import { completeAnswers } from "../../src/project/answers.ts";
import { buildSelection } from "./support/index.ts";

const seededPaths = [
  ".editorconfig",
  ".git-blame-ignore-revs",
  ".github/CODEOWNERS",
  "CODE_OF_CONDUCT.md",
  "CONTRIBUTING.md",
  "GOVERNANCE.md",
];

describe("repo-docs", () => {
  test.each(["single", "monorepo"] as const)(
    "writes the seed files and the agents Region (%s)",
    async (layout) => {
      const built = await buildSelection(["repo-docs"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const paths = built.plan.vfs.paths();
      for (const path of seededPaths) expect(paths).toContain(path);
      expect(String(built.plan.vfs.read(".editorconfig"))).toContain("root = true");
      expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## repo-docs");
    },
  );

  test.each([
    ["single", "main"],
    ["single", "develop"],
    ["monorepo", "main"],
    ["monorepo", "develop"],
  ] as const)("CONTRIBUTING names the chosen trunk (%s, %s)", async (layout, trunk) => {
    const built = await buildSelection(["repo-docs"], layout, { "repo-docs": { trunk } });
    if (!built.ok) throw new Error(built.error.message);
    expect(String(built.plan.vfs.read("CONTRIBUTING.md"))).toContain(
      `Branch from \`${trunk}\`; never push directly to \`${trunk}\`.`,
    );
  });

  test("shares the trunk another Module was given", () => {
    const answers = completeAnswers({ "github-ci": { trunk: "develop" } }, [
      parseManifest(githubCi),
      parseManifest(manifest),
    ]);
    expect(answers["repo-docs"]).toEqual({ trunk: "develop" });
  });

  test("describes only the files it ships", () => {
    expect(parseManifest(manifest).description).toBe(
      "Repository docs: contributing guide, code of conduct, governance, code owners, editor and git blame settings.",
    );
  });
});
