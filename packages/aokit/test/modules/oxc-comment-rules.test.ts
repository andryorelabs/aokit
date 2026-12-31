import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { curatedCombinations } from "../../../../tools/real-build/plan.ts";
import { buildSelection } from "./support/index.ts";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const oxlintBinaryPath = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
const commentRules = [
  "local/no-non-doc-comments",
  "local/no-unlimited-disable",
  "local/no-unused-enable",
];
const lintConfigName = ".oxlintrc.json";

function ignorePatternsOf(text: string): unknown {
  const config: unknown = JSON.parse(text);
  return typeof config === "object" && config !== null && "ignorePatterns" in config
    ? config.ignorePatterns
    : [];
}

/**
 * Lints one render as its `lint` script does, keeping the generated ignore patterns and shipped
 * plugin but enabling the comment rules only, so no dependency of the Project is needed.
 */
async function lintCommentRules(
  modules: readonly string[],
  layout: "single" | "monorepo",
  extraFiles: Readonly<Record<string, string>> = {},
): Promise<{ exitCode: number; output: string }> {
  const built = await buildSelection(modules, layout);
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const configPath = vfs.paths().find((path) => path.endsWith(lintConfigName));
  if (configPath === undefined) throw new Error(`the render has no ${lintConfigName}`);
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxc-comments-"));
  try {
    await Promise.all(
      vfs.paths().map(async (path) => {
        const target = join(directory, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, vfs.read(path) ?? "");
      }),
    );
    await Promise.all(
      Object.entries(extraFiles).map(([path, text]) => writeFile(join(directory, path), text)),
    );
    await writeFile(
      join(directory, configPath),
      JSON.stringify({
        categories: { correctness: "off" },
        jsPlugins: ["./oxlint-plugin.ts"],
        rules: Object.fromEntries(commentRules.map((rule) => [rule, "error"])),
        ignorePatterns: ignorePatternsOf(String(vfs.read(configPath))),
      }),
    );
    const lintProcess = Bun.spawn(
      [
        process.execPath,
        oxlintBinaryPath,
        "--ignore-pattern",
        "**/node_modules/**",
        "--ignore-pattern",
        "**/generated/**",
        "-c",
        configPath,
      ],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const [standardOutput, standardError, exitCode] = await Promise.all([
      new Response(lintProcess.stdout).text(),
      new Response(lintProcess.stderr).text(),
      lintProcess.exited,
    ]);
    return { exitCode, output: standardOutput + standardError };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("oxc comment rules", () => {
  test("the check fails on a plain comment in a generated file", async () => {
    const { exitCode, output } = await lintCommentRules(["oxc"], "single", {
      "extra.ts": "// plain\nexport const answer = 42;\n",
    });
    expect(exitCode).not.toBe(0);
    expect(output).toContain("no-non-doc-comments");
  }, 60_000);

  test.each(
    curatedCombinations
      .filter((combination) => combination.modules.includes("oxc"))
      .map(({ modules, layout }) => [modules.join("+"), layout, modules] as const),
  )(
    "the generated files of %s (%s) pass",
    async (_name, layout, modules) => {
      const { exitCode, output } = await lintCommentRules(modules, layout);
      expect(exitCode, output).toBe(0);
    },
    60_000,
  );
});
