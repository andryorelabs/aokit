import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const styledExtension = ["wxt", "wxt-web", "tailwind4", "base-ui", "shadcn"];
const scratchDirectories: string[] = [];

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
});

afterAll(async () => {
  await Promise.all(
    scratchDirectories.map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function build(layout: "single" | "monorepo", names: readonly string[]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

async function failureOf(names: readonly string[]): Promise<string> {
  const built = await buildSelection(names, "single");
  if (built.ok) throw new Error(`${names.join(",")} resolved`);
  return `${built.error.code}: ${built.error.message}`;
}

describe("wxt-web", () => {
  test.each([
    ["single", "", "src/components/"],
    ["monorepo", "apps/web/", "packages/ui/"],
  ] as const)(
    "renders a styled extension in the web Target (%s)",
    async (layout, web, sharedUi) => {
      const { plan, lockfile } = await build(layout, styledExtension);
      const paths = plan.vfs.paths();
      for (const file of [
        "wxt.config.ts",
        "tsconfig.json",
        "components.json",
        "postcss.config.mjs",
        "entrypoints/background.ts",
        "entrypoints/popup/index.html",
        "entrypoints/popup/App.tsx",
        "src/css.d.ts",
        "src/styles.css",
      ]) {
        expect(paths).toContain(`${web}${file}`);
      }
      expect(paths).toContain(`${sharedUi}lib/utils.ts`);
      expect(paths.filter((path) => path.includes("extension/"))).toEqual([]);

      const main = String(plan.vfs.read(`${web}entrypoints/popup/main.tsx`));
      expect(main).toContain('import "../../src/styles";');
      expect(main).toContain('import { providers } from "./providers";');
      expect(String(plan.vfs.read(`${web}src/styles.ts`))).toContain('import "./styles.css";');
      expect(String(plan.vfs.read(`${web}entrypoints/popup/providers.tsx`))).toContain(
        "export const providers",
      );
      expect(lockfile.modules["wxt-web"]?.version).toBe("1.0.1");
    },
  );

  test.each([
    ["single", ".", "package.json"],
    ["monorepo", "apps/web", "apps/web/package.json"],
  ] as const)("points the scripts at the web Target (%s)", async (layout, web, manifest) => {
    const { plan } = await build(layout, styledExtension);
    const root = packageSchema.parse(JSON.parse(String(plan.vfs.read("package.json"))));
    const command = `bun node_modules/typescript7/bin/tsc --noEmit -p ${web}/tsconfig.json`;
    expect(root.scripts).toMatchObject({
      "ext:build": `bun run --cwd ${web} wxt build`,
      "ext:typecheck": command,
      typecheck: command,
    });
    const owner = packageSchema.parse(JSON.parse(String(plan.vfs.read(manifest))));
    expect(Object.keys(owner.dependencies ?? {})).toContain("wxt");
  });

  test("next and wxt without wxt-web keep the extension in its own Target", async () => {
    const { plan } = await build("monorepo", ["next", "wxt"]);
    expect(plan.vfs.has("apps/extension/wxt.config.ts")).toBe(true);
    expect(plan.vfs.has("apps/web/wxt.config.ts")).toBe(false);
  });

  test("next, wxt and wxt-web fail on the cardinality of web", async () => {
    const failure = await failureOf(["next", "wxt", "wxt-web"]);
    expect(failure).toContain("cardinality");
    expect(failure).toContain("web");
  });

  test("conflicts with end-to-end tests", async () => {
    const failure = await failureOf(["wxt", "wxt-web", "playwright"]);
    expect(failure).toContain("conflict");
    expect(failure).toContain("e2e");
  });

  test("the bun compiler version test passes in a scratch render", async () => {
    const { plan } = await build("single", ["wxt", "wxt-web", "bun-test"]);
    const directory = await mkdtemp(join(tmpdir(), "aokit-wxt-version-"));
    scratchDirectories.push(directory);
    const testPath = join(directory, "tests", "wxt-typescript.test.ts");
    await mkdir(dirname(testPath), { recursive: true });
    await writeFile(testPath, String(plan.vfs.read("tests/wxt-typescript.test.ts")));
    await symlink(join(repositoryRoot, "node_modules"), join(directory, "node_modules"), "dir");

    const run = Bun.spawn([process.execPath, "test"], {
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(run.stderr).text();

    expect(await run.exited).toBe(0);
    expect(output).toContain("1 pass");
  });
});
