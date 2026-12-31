import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { findAdrProblems } from "../../../../registry-src/adr-docs/files/test/support/adr-problems.ts";

const seedDirectory = join(import.meta.dir, "../../../../registry-src/adr-docs/files");
const seed = (name: string): string => readFileSync(join(seedDirectory, name), "utf8");

const adr = "# 0001. Use Bun\n\nStatus: Accepted\nDate: 2026-01-01\n\n## Context\n";
const index = (...files: string[]): string =>
  [
    "| # | Title | Status |",
    "| - | ----- | ------ |",
    ...files.map((file) => `| 1 | [Title](${file}) | Accepted |`),
  ].join("\n");
const valid = { "README.md": index("0001-use-bun.md"), "0001-use-bun.md": adr };

describe("findAdrProblems", () => {
  test("passes on the seeded folder and on a complete record", () => {
    expect(
      findAdrProblems({
        "README.md": seed("adr/README.md"),
        "0000-template.md": seed("adr/template.md"),
      }),
    ).toEqual([]);
    const revised = adr.replace("2026-01-01\n", "2026-01-01\nRevised: 2026-02-01 — moved\n");
    expect(findAdrProblems({ ...valid, "0001-use-bun.md": revised })).toEqual([]);
  });

  test.each([
    ["Status: Accepted\n", "", 'has no "Status:" line'],
    ["Date: 2026-01-01\n", "", 'has no "Date: YYYY-MM-DD" line'],
    ["2026-01-01", "soon", 'has no "Date: YYYY-MM-DD" line'],
    [
      "2026-01-01\n",
      "2026-01-01\nRevised: later\n",
      'has a "Revised:" line that is not "Revised: YYYY-MM-DD — reason"',
    ],
  ])("fails when %j becomes %j", (from, to, message) => {
    expect(findAdrProblems({ ...valid, "0001-use-bun.md": adr.replace(from, to) })).toEqual([
      { file: "0001-use-bun.md", message },
    ]);
  });

  test("fails a bad file name", () => {
    expect(findAdrProblems({ "README.md": index("Use_Bun.md"), "Use_Bun.md": adr })).toEqual([
      { file: "Use_Bun.md", message: "is not named NNNN-kebab-title.md" },
    ]);
  });

  test("fails a missing index row and a row with no file", () => {
    expect(findAdrProblems({ ...valid, "README.md": index("0002-gone.md") })).toEqual([
      { file: "0001-use-bun.md", message: "has no row in the README.md index" },
      { file: "0002-gone.md", message: "has a row in the README.md index but no file" },
    ]);
  });

  test("fails a folder without an index", () => {
    expect(findAdrProblems({})).toEqual([{ file: "README.md", message: "is missing" }]);
  });
});
