import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const compiler = fileURLToPath(new URL("../node_modules/typescript7/bin/tsc", import.meta.url));

test("typecheck runs TypeScript 7", () => {
  const version = execFileSync(process.execPath, [compiler, "--version"], { encoding: "utf8" });
  expect(version.startsWith("Version 7.")).toBe(true);
});
