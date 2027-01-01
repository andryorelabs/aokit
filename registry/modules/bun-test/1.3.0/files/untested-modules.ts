import { expect, test } from "bun:test";
import { join } from "node:path";

import { coverageExemptions } from "./coverage-exemptions";
import { findUntestedModules, readUntestedModulesInput } from "./support/untested-modules";

test("every source module is imported by a test or exempted with a reason", () => {
  const input = readUntestedModulesInput(join(import.meta.dir, ".."), coverageExemptions);
  expect(findUntestedModules(input)).toEqual([]);
});
