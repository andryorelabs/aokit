import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { createLocalRuleLinter } from "./lint-fixture.ts";
import type { LocalRuleLinter } from "./lint-fixture.ts";

let unlimited: LocalRuleLinter;
let unused: LocalRuleLinter;

beforeAll(async () => {
  unlimited = await createLocalRuleLinter("no-unlimited-disable");
  unused = await createLocalRuleLinter("no-unused-enable");
});

afterAll(async () => {
  await Promise.all([unlimited.dispose(), unused.dispose()]);
});

const after = "export const answer = 42;\n";

describe("local/no-unlimited-disable", () => {
  test.each([
    `/* oxlint-disable */\n${after}`,
    `/* eslint-disable */\n${after}`,
    `// oxlint-disable\n${after}`,
    `/* oxlint-disable -- generated file */\n${after}`,
    `export const first = 1;\n/* oxlint-disable */\n${after}`,
    `export const first = 1;\n\n  /* eslint-disable */\n${after}`,
    `// oxlint-disable-next-line\n${after}`,
    `// oxlint-disable-next-line -- reason\n${after}`,
    `export const first = 1; // oxlint-disable-line\n${after}`,
    `export const first = 1;\n// eslint-disable-line\n${after}`,
    `/* oxlint-disable-line */ export const first = 1;\n${after}`,
  ])("rejects %j", async (source) => {
    const messages = await unlimited.lint(source);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Name the rules");
  });

  test.each([
    `/* oxlint-disable no-console */\n${after}`,
    `// oxlint-disable-next-line no-console -- reason\n${after}`,
    `// eslint-disable-line no-console, no-debugger\n${after}`,
    `/// <reference types="bun" />\n${after}`,
    `// see oxlint-disable docs\n${after}`,
  ])("allows %j", async (source) => {
    expect(await unlimited.lint(source)).toEqual([]);
  });
});

describe("local/no-unused-enable", () => {
  test.each([
    `/* oxlint-enable */\n${after}`,
    `/* eslint-enable no-console */\n${after}`,
    `/* oxlint-disable no-debugger */\n${after}/* oxlint-enable no-console */\n`,
    `/* oxlint-disable no-console */\n${after}/* oxlint-enable no-console */\n/* oxlint-enable no-console */\n`,
    `// oxlint-disable-next-line no-console\n${after}/* oxlint-enable no-console */\n`,
  ])("rejects %j", async (source) => {
    const messages = await unused.lint(source);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Remove");
  });

  test.each([
    `/* oxlint-disable no-console -- reason */\n${after}/* oxlint-enable no-console */\n`,
    `/* eslint-disable eslint/no-console */\n${after}/* eslint-enable no-console */\n`,
    `/* oxlint-disable no-console, no-debugger */\n${after}/* oxlint-enable no-console */\n/* oxlint-enable no-debugger */\n`,
    `/* oxlint-disable no-console */\n${after}/* oxlint-enable */\n`,
    `/* oxlint-disable */\n${after}/* oxlint-enable */\n`,
    `/// <reference types="bun" />\n${after}`,
  ])("allows %j", async (source) => {
    expect(await unused.lint(source)).toEqual([]);
  });
});
