import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseManifest } from "@aokit/module";

import {
  checkSelectedRegions,
  RegionSelectionError,
  runRegionCheck,
  UnknownModuleError,
} from "./region-budget-main.ts";
import { checkRegionBudget, contentLines } from "./region-budget.ts";

function manifestWithRegion(content: string, file = "AGENTS.md") {
  return parseManifest({
    name: "demo",
    version: "1.0.0",
    description: "Demo.",
    ops: [{ op: "appendRegion", target: "root", file, region: "agents", content }],
  });
}

const sixLines = "\n## demo\n\none\ntwo\nthree\nfour\nfive\n";

describe("contentLines", () => {
  test("counts neither blank lines nor Region markers", () => {
    const text =
      "<!-- aokit:begin demo:agents -->\n## demo\n\n   \r\nrule\n<!-- aokit:end demo:agents -->\n";

    expect(contentLines(text)).toBe(2);
  });
});

describe("checkRegionBudget", () => {
  test("accepts a Region of 6 content lines and 700 characters", () => {
    expect(checkRegionBudget([manifestWithRegion(sixLines)])).toEqual([]);
    expect(checkRegionBudget([manifestWithRegion(`\n${"a".repeat(700)}\n\n`)])).toEqual([]);
  });

  test("reports a Region with 7 content lines", () => {
    expect(checkRegionBudget([manifestWithRegion(`${sixLines}six\n`)])).toEqual([
      { module: "demo", rule: "lines", actual: 7, limit: 6 },
    ]);
  });

  test("reports a Region with 701 characters", () => {
    expect(checkRegionBudget([manifestWithRegion("a".repeat(701))])).toEqual([
      { module: "demo", rule: "chars", actual: 701, limit: 700 },
    ]);
  });

  test.each(["Key files:", "## Key files", "**Key files**", "Key files, in the emails directory:"])(
    "reports the heading %p",
    (heading) => {
      expect(checkRegionBudget([manifestWithRegion(`## demo\n\n${heading}\n`)])).toEqual([
        { module: "demo", rule: "key-files", actual: 1, limit: 0 },
      ]);
    },
  );

  test("accepts a sentence that only mentions key files", () => {
    const content = "## demo\n\nKey files are listed by `ls`.\n";

    expect(checkRegionBudget([manifestWithRegion(content)])).toEqual([]);
  });

  test("ignores Regions of files other than AGENTS.md", () => {
    const manifest = manifestWithRegion("a\nb\nc\nd\ne\nf\ng\n", ".gitignore");

    expect(checkRegionBudget([manifest])).toEqual([]);
  });
});

function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("check:regions", () => {
  let sourceDir: string;

  beforeAll(async () => {
    sourceDir = await mkdtemp(join(tmpdir(), "aokit-regions-"));
    await writeModule("short", "## short\n\nrule\n");
    await writeModule("long", `${sixLines}six\n`);
    await mkdir(join(sourceDir, "catalog"));
  });

  afterAll(async () => {
    await rm(sourceDir, { recursive: true, force: true });
  });

  async function writeModule(name: string, content: string): Promise<void> {
    const manifest = {
      name,
      version: "1.0.0",
      description: "Fixture.",
      ops: [{ op: "appendRegion", target: "root", file: "AGENTS.md", region: "agents", content }],
    };
    await mkdir(join(sourceDir, name));
    await writeFile(
      join(sourceDir, name, "module.ts"),
      `export default ${JSON.stringify(manifest)};\n`,
    );
  }

  const longProblem = { module: "long", rule: "lines", actual: 7, limit: 6 } as const;

  test("checks only the named Modules", async () => {
    expect(await checkSelectedRegions(["short"], sourceDir)).toEqual([]);
    expect(await checkSelectedRegions(["long"], sourceDir)).toEqual([longProblem]);
  });

  test("checks every Module with --all", async () => {
    expect(await checkSelectedRegions(["--all"], sourceDir)).toEqual([longProblem]);
  });

  test("fails with a typed error on an unknown name", async () => {
    expect(await failureOf(checkSelectedRegions(["short", "nope"], sourceDir))).toBeInstanceOf(
      UnknownModuleError,
    );
  });

  test.each([[[]], [["--all", "short"]]])("rejects the selection %p", async (argv) => {
    expect(await failureOf(checkSelectedRegions(argv, sourceDir))).toBeInstanceOf(
      RegionSelectionError,
    );
  });

  test("reports each problem and returns a failing exit code", async () => {
    const reported: string[] = [];
    const report = (line: string) => reported.push(line);

    expect(await runRegionCheck(["long"], sourceDir, report)).toBe(1);
    expect(reported).toEqual(["long: lines is 7, limit 6"]);
    expect(await runRegionCheck(["short"], sourceDir, report)).toBe(0);
  });
});
