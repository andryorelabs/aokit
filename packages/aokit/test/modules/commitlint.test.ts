import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const publishedFiles = join(import.meta.dir, "../../../../registry/modules/commitlint/1.1.0/files");

test.each(["single", "monorepo"] as const)(
  "commitlint writes the commit-msg hook and config (%s)",
  async (layout) => {
    const built = await buildSelection(["husky", "commitlint"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    expect(String(vfs.read(".husky/commit-msg"))).toContain("commitlint --edit");
    expect(String(vfs.read("commitlint.config.mjs"))).toContain("config-conventional");
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.devDependencies["@commitlint/cli"]).toBe("^21.2.4");
    expect(manifest.devDependencies["@commitlint/config-conventional"]).toBe("^21.2.4");
    expect(manifest.scripts.prepare).toBe("husky");
  },
);

test.each(["main", "develop"])(
  "one trunk answer (%s) reaches the lint:commits script and both hooks",
  async (trunk) => {
    const built = await buildSelection(["husky", "commitlint"], "single", {
      husky: { trunk },
      commitlint: { trunk },
    });
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.scripts["lint:commits"]).toBe(`bun scripts/lint-commits.ts ${trunk}`);
    expect(vfs.has("scripts/lint-commits.ts")).toBe(true);
    expect(String(vfs.read(".husky/pre-push"))).toContain(trunk);
  },
);

test("commitlint appends its agents Region", async () => {
  const built = await buildSelection(["husky", "commitlint"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("## commitlint");
  expect(agents).toContain("## husky");
});

test("commitlint alone fails with an ambiguity error that lists both hook providers", async () => {
  const built = await buildSelection(["commitlint"], "single");
  expect(built.ok).toBe(false);
  if (built.ok) return;
  expect(built.error.code).toBe("requirement_ambiguous");
  expect(built.error.message).toContain("git-hooks");
  expect(built.error.message).toContain("providers: husky, lefthook");
});

test.each(["single", "monorepo"] as const)(
  "husky with commitlint and lint-staged keeps its three hooks (%s)",
  async (layout) => {
    const built = await buildSelection(["oxc", "husky", "commitlint", "lint-staged"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const hooks = vfs.paths().filter((path) => path.startsWith(".husky/"));
    expect(Object.fromEntries(hooks.map((path) => [path, String(vfs.read(path))]))).toEqual({
      ".husky/commit-msg": 'bun x --no-install commitlint --edit "$1"\n',
      ".husky/pre-commit": "bun x --no-install lint-staged\n",
      ".husky/pre-push": "bun scripts/pre-push.ts main\n",
    });
    expect(vfs.has("lefthook.yml")).toBe(false);
  },
);

test.each(["single", "monorepo"] as const)(
  "a husky Project gets the published commitlint files byte for byte (%s)",
  async (layout) => {
    const built = await buildSelection(["oxc", "husky", "commitlint", "lint-staged"], layout);
    if (!built.ok) throw new Error(built.error.message);
    for (const path of ["commitlint.config.mjs", "scripts/lint-commits.ts"]) {
      expect(String(built.plan.vfs.read(path))).toBe(
        readFileSync(join(publishedFiles, path), "utf8"),
      );
    }
  },
);
