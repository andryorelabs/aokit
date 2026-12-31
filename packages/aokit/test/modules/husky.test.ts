import { expect, test } from "bun:test";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

test.each(["single", "monorepo"] as const)(
  "husky writes the prepare script and its dependency (%s)",
  async (layout) => {
    const built = await buildSelection(["husky"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    expect(manifest.scripts.prepare).toBe("husky");
    expect(manifest.devDependencies.husky).toBe("^9.1.7");
    expect(built.plan.vfs.paths().filter((path) => path.startsWith(".husky/"))).toEqual([
      ".husky/pre-push",
    ]);
  },
);

test.each(["main", "develop"])(
  "husky passes the trunk %s to the pre-push script",
  async (trunk) => {
    const built = await buildSelection(["husky"], "single", { husky: { trunk } });
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    expect(String(vfs.read(".husky/pre-push"))).toBe(`bun scripts/pre-push.ts ${trunk}\n`);
    expect(vfs.has("scripts/pre-push.ts")).toBe(true);
    const agents = String(vfs.read("AGENTS.md"));
    expect(agents).toContain(`the trunk (\`${trunk}\`)`);
    expect(agents).not.toContain("`main` or `main`");
  },
);

test("husky appends its agents Region", async () => {
  const built = await buildSelection(["husky"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin husky:agents");
  expect(agents).toContain("## husky");
});
