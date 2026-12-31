import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  findUnreachableDocs,
  reportUnreachableDocs,
} from "../../../../registry-src/adr-docs/files/scripts/docs-index.ts";

const script = join(
  import.meta.dir,
  "../../../../registry-src/adr-docs/files/scripts/docs-index.ts",
);

describe("findUnreachableDocs", () => {
  test("names the orphans, sorted", () => {
    const files = { "README.md": "# Docs\n", "z.md": "", "a/b.md": "" };
    expect(findUnreachableDocs(files)).toEqual(["a/b.md", "z.md"]);
  });

  test("follows links through an intermediate index", () => {
    const files = {
      "README.md": "- [How-to](how-to/README.md)\n",
      "how-to/README.md": "| [Release](cut-a-release.md#steps) | [Up](../guide/a.md) |\n",
      "how-to/cut-a-release.md": "",
      "guide/a.md": "",
    };
    expect(findUnreachableDocs(files)).toEqual([]);
  });

  test.each([
    ["a title", '[A](a.md "Title")'],
    ["angle brackets", "[A](<a.md>)"],
    ["a leading ./", "[A](./a.md)"],
    ["a root path", "[A](/docs/a.md)"],
    ["a query", "[A](a.md?plain=1)"],
    ["percent escapes", "[A](%61.md)"],
    ["a reference definition", "[A][ref]\n\n[ref]: a.md"],
    ["a list continuation", "- item\n\n    [A](a.md)"],
    ["code spans beside it", "`x` [A](a.md) `y`"],
  ])("follows a link with %s", (_name, index) => {
    expect(findUnreachableDocs({ "README.md": index, "a.md": "" })).toEqual([]);
  });

  test("follows a link with a stray percent sign as written", () => {
    const files = { "README.md": "[A](100%.md)", "100%.md": "" };
    expect(findUnreachableDocs(files)).toEqual([]);
  });

  test("follows a link to a folder to its README.md", () => {
    const files = { "README.md": "[ADRs](adr/)", "adr/README.md": "" };
    expect(findUnreachableDocs(files)).toEqual([]);
  });

  test.each([
    ["a fenced block", "```md\n[A](a.md)\n```"],
    ["a tilde fence", "~~~\n```\n[A](a.md)\n~~~"],
    ["a fence in a list", "- item\n\n      ```\n      [A](a.md)\n      ```"],
    ["a quoted fence", "> ```\n> [A](a.md)\n> ```"],
    ["an indented block", "Text\n\n    [A](a.md)"],
    ["a code span", "Write `[A](a.md)`."],
    ["a comment", "<!-- [A](a.md) -->"],
    ["brackets that only a comment separates", "[A]<!-- x -->(a.md)"],
    ["a target that a comment splits", "[A](a<!-- x -->.md)"],
    ["an external URL", "[A](https://example.com/docs/a.md)"],
    ["a protocol-relative URL", "[A](//example.com/a.md)"],
    ["a path outside docs", "[A](../a.md)"],
    ["a fragment", "[A](#a.md)"],
  ])("ignores a link in %s", (_name, index) => {
    expect(findUnreachableDocs({ "README.md": index, "a.md": "" })).toEqual(["a.md"]);
  });

  test("ends on a link cycle and still reports the orphan", () => {
    const files = {
      "README.md": "[A](a.md)",
      "a.md": "[B](b.md) [self](a.md)",
      "b.md": "[A](a.md) [Index](README.md)",
      "c.md": "[C](c.md)",
    };
    expect(findUnreachableDocs(files)).toEqual(["c.md"]);
  });

  test("reports every file when there is no index", () => {
    expect(findUnreachableDocs({ "a.md": "[B](b.md)", "b.md": "" })).toEqual(["a.md", "b.md"]);
  });
});

describe("lint:docs-index", () => {
  const scratch: string[] = [];

  function project(files: Readonly<Record<string, string>>): string {
    const directory = mkdtempSync(join(tmpdir(), "aokit-docs-index-"));
    scratch.push(directory);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), content);
    }
    return directory;
  }

  function report(files: Readonly<Record<string, string>>): { exitCode: number; output: string } {
    const lines: string[] = [];
    const exitCode = reportUnreachableDocs(project(files), {
      write: (message) => lines.push(message),
    });
    return { exitCode, output: lines.join("") };
  }

  afterEach(() => {
    for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  test("passes when every Markdown file is reachable", () => {
    const result = report({
      "docs/README.md": "[A](deep/a.mdx)",
      "docs/deep/a.mdx": "",
      "docs/logo.svg": "",
    });
    expect(result).toEqual({ exitCode: 0, output: "" });
  });

  test("reports each orphan by its path from the root", () => {
    const result = report({ "docs/README.md": "# Docs\n", "docs/orphan.md": "" });
    expect(result).toEqual({
      exitCode: 1,
      output: "lint:docs-index: docs/orphan.md is not reachable from docs/README.md\n",
    });
  });

  test("fails a Project without an index", () => {
    const result = report({});
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("docs/README.md is missing");
  });

  test("the entry fails and names the orphan", () => {
    const directory = project({ "docs/README.md": "# Docs\n", "docs/deep/orphan.md": "" });
    const result = Bun.spawnSync([process.execPath, script], { cwd: directory });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain(
      "docs/deep/orphan.md is not reachable from docs/README.md",
    );
  });
});
