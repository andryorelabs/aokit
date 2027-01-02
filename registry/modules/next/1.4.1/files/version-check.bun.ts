import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

test("typecheck resolves the TypeScript 7 compiler", () => {
  const binPath = ["../", "../apps/web/"]
    .map((directory) =>
      fileURLToPath(new URL(`${directory}node_modules/typescript7/bin/tsc`, import.meta.url)),
    )
    .find((path) => existsSync(path));
  expect(typeof binPath).toBe("string");
  const version = execFileSync(process.execPath, [String(binPath), "--version"], {
    encoding: "utf8",
  });
  expect(version.slice(0, "Version 7.".length)).toBe("Version 7.");
});
