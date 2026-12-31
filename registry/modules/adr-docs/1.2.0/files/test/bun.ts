import { expect, test } from "bun:test";
import { join } from "node:path";

import { findAdrProblems, readAdrFiles } from "./support/adr-problems";

test("the ADRs in docs/adr are dated, named and indexed", () => {
  const files = readAdrFiles(join(process.cwd(), "docs", "adr"));
  const report = findAdrProblems(files).map(({ file, message }) => `${file} ${message}`);
  expect(report.join("\n")).toBe("");
});
