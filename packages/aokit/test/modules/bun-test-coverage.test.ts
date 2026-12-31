import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  findUntestedModules,
  readUntestedModulesInput,
} from "../../../../registry-src/bun-test/files/support/untested-modules.ts";

const filesDirectory = join(import.meta.dir, "../../../../registry-src/bun-test/files");
const scratch: string[] = [];

function project(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), "aokit-bun-test-"));
  scratch.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

afterEach(() => {
  for (const root of scratch.splice(0)) rmSync(root, { recursive: true, force: true });
});

const managed = (name: string): string => readFileSync(join(filesDirectory, name), "utf8");

function runTests(root: string): { exitCode: number; output: string } {
  const run = Bun.spawnSync([process.execPath, "test"], { cwd: root });
  const output = run.stdout.toString() + run.stderr.toString();
  return { exitCode: run.exitCode, output: output.replaceAll("\\", "/") };
}

describe("findUntestedModules", () => {
  const input = {
    modules: ["src/one.ts", "src/two.ts"],
    importedModules: new Set(["src/one.ts"]),
    generatedFiles: new Set<string>(),
    exemptions: {},
  };

  test("names a module that no test imports", () => {
    expect(findUntestedModules(input)).toEqual([
      "src/two.ts is not imported by any test and has no exemption",
    ]);
  });

  test("accepts an exemption with a reason and ignores generated files", () => {
    expect(
      findUntestedModules({ ...input, exemptions: { "src/two.ts": "process entry point" } }),
    ).toEqual([]);
    expect(findUntestedModules({ ...input, generatedFiles: new Set(["src/two.ts"]) })).toEqual([]);
  });

  test("fails an exemption without a reason", () => {
    expect(findUntestedModules({ ...input, exemptions: { "src/two.ts": " " } })).toEqual([
      "exemption for src/two.ts has no reason",
    ]);
  });

  test("fails a stale exemption", () => {
    const exemptions = { "src/one.ts": "old", "src/two.ts": "ok", "src/gone.ts": "old" };
    expect(findUntestedModules({ ...input, exemptions })).toEqual([
      "exemption for src/one.ts is stale: a test imports it",
      "exemption for src/gone.ts is stale: there is no such source module",
    ]);
    expect(
      findUntestedModules({
        ...input,
        generatedFiles: new Set(["src/two.ts"]),
        exemptions: { "src/two.ts": "ok" },
      }),
    ).toEqual(["exemption for src/two.ts is stale: aokit generated the file"]);
  });
});

describe("readUntestedModulesInput", () => {
  test("follows relative, alias and workspace imports and skips type-only modules", () => {
    const root = project({
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
      "aokit.lock.json": JSON.stringify({ files: { "src/generated.ts": {} } }),
      "src/relative.ts": "export const a = 1;\n",
      "src/aliased.ts": "export const b = 1;\n",
      "src/generated.ts": "export const c = 1;\n",
      "src/types.ts": "export interface D {\n  d: string;\n}\n",
      "src/globals.d.ts": "declare const e: string;\n",
      "src/inline.test.ts":
        'import "./relative";\nimport "@/aliased";\nimport "node:fs";\nimport "absent";\n',
      "apps/web/src/lonely.tsx": "export const f = 1;\n",
      "node_modules/pkg/src/dependency.ts": "export const g = 1;\n",
      "tests/src/helper.ts": "export const h = 1;\n",
      "scripts/outside.ts": "export const i = 1;\n",
    });

    const read = readUntestedModulesInput(root, {});

    expect(read.modules).toEqual([
      "apps/web/src/lonely.tsx",
      "src/aliased.ts",
      "src/generated.ts",
      "src/relative.ts",
    ]);
    expect([...read.importedModules].toSorted()).toEqual(["src/aliased.ts", "src/relative.ts"]);
    expect([...read.generatedFiles]).toEqual(["src/generated.ts"]);
  });

  test("treats every file as hand-written without a lockfile", () => {
    const root = project({ "src/a.ts": "export const a = 1;\n" });
    expect(readUntestedModulesInput(root, {}).generatedFiles.size).toBe(0);
  });

  test("skips generated directories that the lockfile does not record", () => {
    const root = project({
      "aokit.lock.json": JSON.stringify({ files: {} }),
      "src/db/generated/client.ts": "export const client = 1;\n",
      "src/db/index.ts": "export const db = 1;\n",
    });
    expect(readUntestedModulesInput(root, {}).modules).toEqual(["src/db/index.ts"]);
  });

  test("rejects a lockfile without a files record", () => {
    const root = project({ "aokit.lock.json": "[]" });
    expect(() => readUntestedModulesInput(root, {})).toThrow("aokit.lock.json");
  });
});

describe("the managed coverage gate", () => {
  const covered = Object.fromEntries(
    Array.from({ length: 9 }, (_, index) => [
      `src/covered${index}.ts`,
      `export function covered${index}(): number {\n  return ${index};\n}\n`,
    ]),
  );
  const coveredTest = [
    'import { expect, test } from "bun:test";',
    ...Object.keys(covered).map((_, i) => `import { covered${i} } from "../src/covered${i}";`),
    ...Object.keys(covered).map((_, i) => `test("${i}", () => expect(covered${i}()).toBe(${i}));`),
  ].join("\n");
  const scaffold = {
    "bunfig.toml": managed("bunfig.template.toml"),
    "tests/setup.ts": managed("setup.ts"),
    "tests/covered.test.ts": coveredTest,
    ...covered,
  };

  test("fails one file below 0.8 while the total is above it", () => {
    const root = project({
      ...scaffold,
      "src/partial.ts":
        "export function used(): number {\n  return 1;\n}\nexport function unused(x: number): number {\n  const y = x + 1;\n  return y + 1;\n}\n",
      "tests/partial.test.ts":
        'import { test } from "bun:test";\nimport { used } from "../src/partial";\ntest("used", () => void used());\n',
    });

    const { exitCode, output } = runTests(root);

    expect(output).toContain("src/partial.ts");
    const total = /All files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(output);
    expect(Number(total?.[1])).toBeGreaterThan(80);
    expect(Number(total?.[2])).toBeGreaterThan(80);
    expect(exitCode).not.toBe(0);
  });

  test("passes when every file meets the floor", () => {
    expect(runTests(project(scaffold)).exitCode).toBe(0);
  });

  test("the managed test fails and names a module nobody imports", () => {
    const root = project({
      ...scaffold,
      "tests/coverage-exemptions.ts": managed("coverage-exemptions.ts"),
      "tests/support/untested-modules.ts": managed("support/untested-modules.ts"),
      "tests/untested-modules.test.ts": managed("untested-modules.ts"),
      "src/orphan.ts": "export const orphan = 1;\n",
    });

    const { exitCode, output } = runTests(root);

    expect(output).toContain("src/orphan.ts is not imported by any test");
    expect(exitCode).not.toBe(0);
  });
});
