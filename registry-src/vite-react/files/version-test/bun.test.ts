import { expect, test } from "bun:test";

test("typescript is 6 for API tools and typescript7 is 7 for typecheck", async () => {
  const api: unknown = await import("../{{target:web}}/node_modules/typescript/package.json");
  const compiler: unknown = await import("../{{target:web}}/node_modules/typescript7/package.json");
  expect(JSON.stringify(api).includes('"version":"6.')).toBe(true);
  expect(JSON.stringify(compiler).includes('"version":"7.')).toBe(true);
});
