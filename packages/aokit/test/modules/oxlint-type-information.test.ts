import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { z } from "zod";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const filesRoot = join(repositoryRoot, "registry-src", "oxlint-strict", "files");
const oxlintBinaryPath = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");

const typeReadingPlugin = `import { withTypeInformation } from "./type-information.mjs";

export default withTypeInformation({
  meta: { name: "synthetic" },
  rules: {
    "report-type": {
      create: (context) => ({
        VariableDeclarator(node) {
          const services = context.sourceCode.parserServices;
          const message = services?.program
            ? services.program.getTypeChecker().typeToString(services.getTypeAtLocation(node.id))
            : "untyped";
          context.report({ node, message });
        },
      }),
    },
    "require-types": {
      meta: { docs: { requiresTypeChecking: true } },
      create: (context) => {
        if (!context.sourceCode.parserServices?.program) throw new Error("no type information");
        return {
          VariableDeclarator: (node) => context.report({ node, message: "has types" }),
        };
      },
    },
    "report-names": {
      create: (context) => {
        const services = context.sourceCode.parserServices;
        const describe = (node) => {
          const tsNode = services.esTreeNodeToTSNodeMap.get(node);
          const type = services.program.getTypeChecker().typeToString(services.getTypeAtLocation(node));
          const back = services.tsNodeToESTreeNodeMap.get(tsNode)?.type;
          context.report({ node, message: [node.type, type, back].join(" ") });
        };
        return {
          "VariableDeclarator > Identifier.id": describe,
          "FunctionDeclaration, ChainExpression, LogicalExpression": describe,
          "FunctionDeclaration > Identifier.params": describe,
        };
      },
    },
  },
});
`;

const oxlintConfig = (rule: string) =>
  JSON.stringify({
    categories: { correctness: "off" },
    jsPlugins: ["./synthetic-plugin.mjs"],
    rules: { [`synthetic/${rule}`]: "error" },
  });

const reportSchema = z.object({
  diagnostics: z.array(z.object({ message: z.string(), filename: z.string() })),
});

const directories: string[] = [];

/**
 * Writes the given files, the shipped wrapper and a synthetic plugin that reads types into a
 * scratch Project whose `node_modules` is the repository's.
 */
async function project(files: Readonly<Record<string, string>>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-type-information-"));
  directories.push(directory);
  const all = {
    ".oxlintrc.json": oxlintConfig("report-type"),
    "synthetic-plugin.mjs": typeReadingPlugin,
    "type-information.mjs": await Bun.file(join(filesRoot, "type-information.mjs")).text(),
    ...files,
  };
  await Promise.all(
    Object.entries(all).map(async ([path, content]) => {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content);
    }),
  );
  await symlink(join(repositoryRoot, "node_modules"), join(directory, "node_modules"), "dir");
  return directory;
}

async function lint(directory: string, ...paths: readonly string[]) {
  const subprocess = Bun.spawn(
    [process.execPath, oxlintBinaryPath, "-c", ".oxlintrc.json", "--format", "json", ...paths],
    { cwd: directory, stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr] = await Promise.all([
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
    subprocess.exited,
  ]);
  return { stdout, output: `${stdout}\n${stderr}` };
}

async function messages(directory: string, ...paths: readonly string[]) {
  const { stdout } = await lint(directory, ...paths);
  return reportSchema
    .parse(JSON.parse(stdout))
    .diagnostics.map((diagnostic) => `${diagnostic.filename}: ${diagnostic.message}`)
    .toSorted();
}

const tsconfig = (include: readonly string[]) =>
  JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include });

describe("oxlint-strict type information", () => {
  beforeAll(() => {
    directories.length = 0;
  });

  afterAll(async () => {
    await Promise.all(
      directories.map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  test("gives a jsPlugin rule the program of the nearest tsconfig", async () => {
    const directory = await project({
      "tsconfig.json": tsconfig(["root.ts"]),
      "root.ts": "export const total = 1 + 2;\n",
      "nested/tsconfig.json": tsconfig(["inner.ts"]),
      "nested/inner.ts": "export const names = ['a'].map((name) => name);\n",
    });

    expect(await messages(directory, "root.ts", "nested/inner.ts")).toEqual([
      "nested/inner.ts: string[]",
      "root.ts: number",
    ]);
  });

  test("lints a file outside every tsconfig without types", async () => {
    const directory = await project({
      "included/tsconfig.json": tsconfig(["only.ts"]),
      "included/only.ts": "export const only = 1;\n",
      "included/excluded.ts": "export const excluded = 1;\n",
      "orphan.ts": "export const orphan = 1;\n",
    });

    expect(await messages(directory, "included/excluded.ts", "orphan.ts")).toEqual([
      "included/excluded.ts: untyped",
      "orphan.ts: untyped",
    ]);
  });

  test("skips a rule that requires types in a file outside every tsconfig", async () => {
    const directory = await project({
      ".oxlintrc.json": oxlintConfig("require-types"),
      "included/tsconfig.json": tsconfig(["only.ts"]),
      "included/only.ts": "export const only = 1;\n",
      "orphan.ts": "export const orphan = 1;\n",
    });

    expect(await messages(directory, "included/only.ts", "orphan.ts")).toEqual([
      "included/only.ts: has types",
    ]);
  });

  test("pairs exported, annotated and unterminated nodes with their TypeScript nodes", async () => {
    const directory = await project({
      ".oxlintrc.json": oxlintConfig("report-names"),
      "tsconfig.json": tsconfig(["sample.ts"]),
      "sample.ts":
        "export function read(input?: { name: string }) {\n  input && input.name\n  return input?.name;\n}\nexport const size: number | string = 1;\n",
    });

    expect(await messages(directory, "sample.ts")).toEqual([
      "sample.ts: ChainExpression string | undefined ChainExpression",
      "sample.ts: FunctionDeclaration (input?: { name: string; } | undefined) => string | undefined FunctionDeclaration",
      "sample.ts: Identifier string | number Identifier",
      "sample.ts: Identifier { name: string; } | undefined Identifier",
      "sample.ts: LogicalExpression string | undefined LogicalExpression",
    ]);
  });

  /**
   * Only the end of the path is compared: macOS reports the temporary directory behind its link, and
   * TypeScript writes Windows paths with forward slashes.
   */
  test("names the path of an unreadable tsconfig", async () => {
    const directory = await project({
      "broken/tsconfig.json": "{ not json",
      "broken/sample.ts": "export const sample = 1;\n",
    });

    const { output } = await lint(directory, "broken/sample.ts");

    expect(output).toMatch(
      new RegExp(String.raw`cannot read .+/${basename(directory)}/broken/tsconfig\.json: `, "u"),
    );
  });
});
