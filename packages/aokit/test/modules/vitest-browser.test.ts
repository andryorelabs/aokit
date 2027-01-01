import { expect, test } from "bun:test";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});

const selection = ["vite-react", "vitest-browser"];
const dependencyNames = [
  "@vitest/browser-playwright",
  "playwright",
  "vitest",
  "vitest-browser-react",
];

function readPackage(vfs: { read(path: string): string | Uint8Array | undefined }, path: string) {
  return packageSchema.parse(JSON.parse(String(vfs.read(path))));
}

async function build(modules: string[], layout: "single" | "monorepo" = "single") {
  const built = await buildSelection(modules, layout);
  if (!built.ok) throw new Error(built.error.message);
  return built.plan.vfs;
}

async function failureOf(modules: string[]): Promise<string> {
  const built = await buildSelection(modules, "single");
  if (built.ok) throw new Error(`expected ${modules.join(", ")} to fail resolution`);
  return built.error.message;
}

test.each(["single", "monorepo"] as const)(
  "vitest-browser writes the config, setup, example test, script and dependencies (%s)",
  async (layout) => {
    const vfs = await build(selection, layout);
    const webDirectory = layout === "single" ? "" : "apps/web/";
    const config = String(vfs.read(`${webDirectory}vitest.browser.config.ts`));
    expect(config).toContain('include: ["**/*.browser-test.tsx"]');
    expect(config).toContain('setupFiles: ["./vitest.browser.setup.ts"]');
    expect(config).toContain('browser: "chromium"');
    expect(vfs.has(`${webDirectory}vitest.browser.setup.ts`)).toBe(true);
    expect(vfs.has(`${webDirectory}src/greeting.browser-test.tsx`)).toBe(true);
    const web = readPackage(vfs, `${webDirectory}package.json`);
    for (const name of dependencyNames) {
      expect(web.devDependencies[name]).toBeDefined();
    }
    const root = readPackage(vfs, "package.json");
    const target = layout === "single" ? "." : "apps/web";
    expect(root.scripts["test:browser"]).toBe(
      `bun run --cwd ${target} vitest run -c vitest.browser.config.ts`,
    );
    if (layout === "monorepo") {
      for (const name of dependencyNames) expect(root.devDependencies[name]).toBeUndefined();
    }
  },
);

test("the vitest unit command leaves *.browser-test.tsx files out", async () => {
  const vfs = await build([...selection, "vitest"]);
  const config = String(vfs.read("vitest.config.ts"));
  const include = z
    .array(z.string())
    .parse(JSON.parse(/include: (\[.*\])/u.exec(config)?.[1] ?? "null"));
  const matches = (path: string) => include.some((glob) => new Bun.Glob(glob).match(path));
  expect(matches("src/greeting.test.ts")).toBe(true);
  expect(matches("src/greeting.browser-test.tsx")).toBe(false);
  expect(readPackage(vfs, "package.json").scripts.test).toBe("vitest run");
});

test("the bun unit command leaves *.browser-test.tsx files out", async () => {
  const vfs = await build([...selection, "bun-test"]);
  expect(readPackage(vfs, "package.json").scripts.test).toBe(
    'bun test --path-ignore-patterns "**/*.integration.test.ts"',
  );
  const bunTestFiles = new Bun.Glob("**/*{.test,_test,.spec,_spec}.{js,jsx,ts,tsx}");
  expect(bunTestFiles.match("src/greeting.browser-test.tsx")).toBe(false);
});

test("vitest-browser appends its agents Region", async () => {
  const vfs = await build(selection);
  const agents = String(vfs.read("AGENTS.md"));
  expect(agents).toContain("## vitest-browser");
  expect(agents).toContain("bun run test:browser");
});

test("vitest-browser without a React web Target fails resolution naming web:react", async () => {
  expect(await failureOf(["vitest-browser"])).toContain("web:react");
});

test("vitest-browser with vitest-react fails resolution naming the conflict", async () => {
  const message = await failureOf(["vite-react", "vitest", "vitest-react", "vitest-browser"]);
  expect(message).toContain("vitest-browser");
  expect(message).toContain("vitest-react");
  expect(message.toLowerCase()).toContain("conflict");
});

test.each(["single", "monorepo"] as const)(
  "vitest-browser tells Knip about its config in %s",
  async (layout) => {
    const vfs = await build([...selection, "knip", "oxc"], layout);
    const workspace = layout === "monorepo" ? "apps/web" : ".";
    const knip: unknown = JSON.parse(String(vfs.read("knip.json")));
    expect(knip).toHaveProperty(["workspaces", workspace, "vitest", "config"]);
    expect(JSON.stringify(knip)).toContain("vitest.browser.config.ts");
  },
);
