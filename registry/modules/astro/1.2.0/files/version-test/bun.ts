import { expect, test } from "bun:test";

const installed = ["..", "{{target:web}}", "node_modules"];

function manifestPath(name: string): string {
  return [...installed, name, "package.json"].join("/");
}

test("typescript is 6 for API tools and typescript7 is 7 for typecheck", async () => {
  const api: unknown = await import(manifestPath("typescript"));
  const compiler: unknown = await import(manifestPath("typescript7"));
  expect(JSON.stringify(api).includes('"version":"6.')).toBe(true);
  expect(JSON.stringify(compiler).includes('"version":"7.')).toBe(true);
});
