import { describe, expect, test } from "bun:test";

import { baseWithoutUnknownScripts } from "../../src/lifecycle/composed-base.ts";
import { lockfileOf, vfsOf } from "../merge/harness.ts";

const packageJson = (scripts: Record<string, string>): string =>
  `${JSON.stringify({ scripts }, null, 2)}\n`;

const base = vfsOf({ "package.json": packageJson({ check: "bun run lint", lint: "oxlint" }) });
const next = vfsOf({
  "package.json": packageJson({ check: "bun run lint && bun run knip", lint: "oxlint" }),
});
const oldLockfile = lockfileOf({ "package.json": { content: "{}", owners: ["oxc"] } });

describe("baseWithoutUnknownScripts", () => {
  test("keeps the base of a Project whose Lockfile records composed scripts", () => {
    const lockfile = lockfileOf({ "package.json": { content: "{}", owners: ["aokit", "oxc"] } });
    expect(baseWithoutUnknownScripts(lockfile, base, next, packageJson({}))).toBe(base);
  });

  test("drops the composed scripts of an older Project and leaves the given base alone", () => {
    const adjusted = baseWithoutUnknownScripts(
      oldLockfile,
      base,
      next,
      new TextEncoder().encode(packageJson({ lint: "oxlint", mine: "x" })),
    );
    expect(adjusted.read("package.json")).toBe(packageJson({ lint: "oxlint" }));
    expect(base.read("package.json")).toContain('"check"');
  });

  test("takes the next value for a composed name the owner already uses", () => {
    const user = packageJson({ check: "make check" });
    expect(baseWithoutUnknownScripts(oldLockfile, base, next, user).read("package.json")).toBe(
      next.read("package.json"),
    );
  });

  test("drops the composed scripts when package.json is missing or does not parse", () => {
    for (const user of [undefined, "{ broken"]) {
      const adjusted = baseWithoutUnknownScripts(oldLockfile, base, next, user);
      expect(adjusted.read("package.json")).toBe(packageJson({ lint: "oxlint" }));
    }
  });
});
