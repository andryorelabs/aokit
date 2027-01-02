import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parse } from "yaml";
import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const sourceRoot = join(import.meta.dir, "../../../../registry-src");

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

const commitMessageHook = {
  jobs: [{ name: "commitlint", run: "bun x --no-install commitlint --edit {1}" }],
};

function prePushHook(trunk: string) {
  return {
    jobs: [{ name: "pre-push", run: `bun scripts/pre-push.ts ${trunk}`, use_stdin: true }],
  };
}

async function render(...parameters: Parameters<typeof buildSelection>) {
  const built = await buildSelection(...parameters);
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  return {
    hooks: z.record(z.string(), z.unknown()).parse(parse(String(vfs.read("lefthook.yml")))),
    manifest: packageSchema.parse(JSON.parse(String(vfs.read("package.json")))),
    agents: String(vfs.read("AGENTS.md")),
    paths: vfs.paths(),
  };
}

test.each(["single", "monorepo"] as const)(
  "lefthook with commitlint renders the commit-msg job and no Husky file (%s)",
  async (layout) => {
    const { hooks, paths } = await render(["lefthook", "oxc", "commitlint"], layout);
    expect(hooks["commit-msg"]).toEqual(commitMessageHook);
    expect(hooks["pre-push"]).toEqual(prePushHook("main"));
    expect(paths.filter((path) => path.startsWith(".husky/"))).toEqual([]);
  },
);

test("lefthook without commitlint has no commit-msg job", async () => {
  const { hooks } = await render(["lefthook", "oxc"], "single");
  expect(hooks).not.toHaveProperty("commit-msg");
  expect(hooks["pre-push"]).toEqual(prePushHook("main"));
});

test.each(["single", "monorepo"] as const)(
  "lefthook installs its hooks from the prepare script (%s)",
  async (layout) => {
    const { manifest, paths } = await render(["lefthook", "oxc"], layout);
    expect(manifest.scripts.prepare).toBe("bun scripts/prepare.ts");
    expect(manifest.devDependencies.lefthook).toBe("^2.3.3");
    expect(manifest.devDependencies["@types/bun"]).toBeDefined();
    for (const path of ["scripts/prepare.ts", "scripts/pre-push.ts", "scripts/tsconfig.json"]) {
      expect(paths).toContain(path);
    }
  },
);

test("the trunk Answer reaches the pre-push job and the agents Region", async () => {
  const { hooks, agents } = await render(["lefthook", "oxc"], "single", {
    lefthook: { trunk: "develop" },
  });
  expect(hooks["pre-push"]).toEqual(prePushHook("develop"));
  expect(agents).toContain("aokit:begin lefthook:agents");
  expect(agents).toContain("the trunk (`develop`)");
});

test("lefthook declares the same trunk Answer as husky and commitlint", async () => {
  const schema = z.object({ default: z.object({ answers: z.object({ trunk: z.unknown() }) }) });
  const [lefthook, husky, commitlint] = await Promise.all(
    ["lefthook", "husky", "commitlint"].map(async (name) =>
      schema.parse(await import(join(sourceRoot, name, "module.ts"))),
    ),
  );
  expect(lefthook?.default.answers.trunk).toBeDefined();
  expect(lefthook?.default.answers.trunk).toEqual(husky?.default.answers.trunk);
  expect(lefthook?.default.answers.trunk).toEqual(commitlint?.default.answers.trunk);
});

test("lefthook without a linter and a formatter fails naming the Capability", async () => {
  const built = await buildSelection(["lefthook"], "single");
  expect(built.ok).toBe(false);
  if (built.ok) return;
  expect(built.error.message).toMatch(/"(lint|format)"/);
});

test.each([
  ["husky", ["lefthook", "oxc", "husky"], "git-hooks"],
  ["lint-staged", ["lefthook", "oxc", "lint-staged"], "staged-checks"],
])("lefthook with %s fails on the shared Capability", async (other, selection, capability) => {
  const built = await buildSelection(selection, "single");
  expect(built.ok).toBe(false);
  if (built.ok) return;
  expect(built.error.message).toContain(`"${capability}"`);
  expect(built.error.message).toContain("lefthook");
  expect(built.error.message).toContain(other);
});

test.each(["scripts/pre-push.ts", "scripts.tsconfig.json"])(
  "lefthook ships the same %s as husky, byte for byte",
  (file) => {
    const [lefthook, husky] = ["lefthook", "husky"].map((name) =>
      readFileSync(join(sourceRoot, name, "files", file)),
    );
    expect(husky === undefined ? undefined : lefthook?.equals(husky)).toBe(true);
  },
);
