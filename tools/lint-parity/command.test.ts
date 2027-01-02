import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadReference, runParityRules } from "./command";
import { checkRuleCoverage } from "./coverage";

let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "lint-parity-"));
  await Bun.write(
    join(directory, "plugin.mjs"),
    'export default { meta: { name: "x" }, rules: { a: { create: () => ({}) } } };\n',
  );
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function run(args: readonly string[]): Promise<{ exitCode: number; lines: string[] }> {
  const lines: string[] = [];
  const exitCode = await runParityRules({
    args,
    cwd: directory,
    reference: [
      { rule: "no-var", owner: "a" },
      { rule: "x-js/a", options: [{ k: 1 }], owner: "a" },
      { rule: "prefer-spread", owner: "a" },
    ],
    print: (line) => {
      lines.push(line);
    },
  });
  return { exitCode, lines };
}

async function writeConfig(name: string, rules: Record<string, unknown>): Promise<void> {
  await Bun.write(
    join(directory, name),
    JSON.stringify({
      jsPlugins: [{ name: "x-js", specifier: "./plugin.mjs" }],
      categories: { correctness: "off" },
      rules,
    }),
  );
}

describe("runParityRules", () => {
  test("passes a config that enables every rule, jsPlugin rules included", async () => {
    await writeConfig("equal.json", {
      "eslint/no-var": "error",
      "x-js/a": ["error", { k: 1 }],
      "prefer-spread": "error",
    });
    expect(await run(["equal.json"])).toEqual({
      exitCode: 0,
      lines: ["0 new, 0 removed, 0 changed, 0 gaps"],
    });
  });

  test("lists new, removed and changed rules and the gaps", async () => {
    await writeConfig("other.json", {
      "no-var": "error",
      "x-js/a": ["error", { k: 2 }],
      "prefer-const": "error",
    });
    expect(await run(["other.json"])).toEqual({
      exitCode: 1,
      lines: [
        "new: prefer-const",
        "removed: prefer-spread",
        "changed: x-js/a",
        "gap options: x-js/a (a)",
        "gap missing: prefer-spread (a)",
        "1 new, 1 removed, 1 changed, 2 gaps",
      ],
    });
  });

  test("reads the rules an override enables", async () => {
    await Bun.write(
      join(directory, "override.json"),
      JSON.stringify({
        categories: { correctness: "off" },
        overrides: [{ files: ["**/*.ts"], rules: { "no-var": "error" } }],
      }),
    );
    const { lines } = await run(["override.json"]);
    expect(lines).not.toContain("removed: no-var");
  });

  test("asks for exactly one config", async () => {
    expect(await run([])).toEqual({
      exitCode: 2,
      lines: ["usage: bun run parity:rules <oxlint config>"],
    });
  });

  test("reports a config Oxlint cannot read", async () => {
    const result = await run(["absent.json"]);
    expect(result.exitCode).toBe(2);
    expect(result.lines.join("\n")).toContain("absent.json");
  });
});

describe("committed reference", () => {
  test("rejects a file that is not a list of rules", async () => {
    await Bun.write(join(directory, "broken.json"), '[{ "owner": "a" }]');
    const error = await loadReference(join(directory, "broken.json")).catch(
      (reason: unknown) => reason,
    );
    expect(String(error)).toContain("is not a list of reference rules");
  });

  test("has no blank reason and no duplicate entry", async () => {
    const reference = await loadReference();
    const everyRule = Object.fromEntries(
      reference.map((entry) => [entry.rule, ["deny", entry.options ?? []]]),
    );
    expect(checkRuleCoverage(reference, { rules: everyRule })).toEqual([]);
  });
});
