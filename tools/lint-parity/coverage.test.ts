import { describe, expect, test } from "bun:test";

import { checkRuleCoverage, diffRules, normalizeRuleId } from "./coverage";

describe("normalizeRuleId", () => {
  test.each([
    ["eslint/no-var", "no-var"],
    ["no-var", "no-var"],
    ["@typescript-eslint/no-explicit-any", "typescript/no-explicit-any"],
    ["typescript-eslint/no-explicit-any", "typescript/no-explicit-any"],
    ["jsx_a11y/alt-text", "jsx-a11y/alt-text"],
    ["@next/next/no-img-element", "nextjs/no-img-element"],
    ["react-hooks/rules-of-hooks", "react/rules-of-hooks"],
    ["react-hooks-js/purity", "react-hooks-js/purity"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeRuleId(input)).toBe(expected);
  });
});

describe("checkRuleCoverage", () => {
  test("passes a rule enabled under a differently spelled id with equal options", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "no-var", owner: "a" },
        { rule: "jsx-a11y/alt-text", options: [{ img: ["Image"] }], owner: "b" },
      ],
      {
        rules: { "eslint/no-var": "deny" },
        overrides: [{ rules: { "jsx_a11y/alt-text": ["deny", [{ img: ["Image"] }]] } }],
      },
    );
    expect(gaps).toEqual([]);
  });

  test("names a missing rule, including one that is only switched off", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "no-var", owner: "a" },
        { rule: "prefer-spread", owner: "a" },
      ],
      { rules: { "prefer-spread": "allow" }, overrides: [{ rules: {} }] },
    );
    expect(gaps).toEqual([
      { rule: "no-var", kind: "missing", owner: "a" },
      { rule: "prefer-spread", kind: "missing", owner: "a" },
    ]);
  });

  test("names a rule with different options, stricter or not", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "typescript/return-await", options: ["in-try-catch"], owner: "a" },
        { rule: "no-var", owner: "a" },
      ],
      { rules: { "typescript/return-await": "deny", "no-var": ["deny", ["x"]] } },
    );
    expect(gaps).toEqual([
      { rule: "typescript/return-await", kind: "options", owner: "a" },
      { rule: "no-var", kind: "options", owner: "a" },
    ]);
  });

  test("takes the top-level options over an override's, and an override's for other rules", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "no-var", options: [1], owner: "a" },
        { rule: "prefer-spread", options: [2], owner: "a" },
      ],
      {
        rules: { "no-var": ["deny", [1]] },
        overrides: [
          { rules: { "no-var": ["deny", [3]], "prefer-spread": "allow" } },
          { rules: { "prefer-spread": ["deny", [2]] } },
        ],
      },
    );
    expect(gaps).toEqual([]);
  });

  test("accepts a reason in place of a rule, and lets an owned rule keep other options", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "local/app-only", reason: "specific to one app" },
        { rule: "no-var", options: [1], owner: "a", reason: "stricter default" },
        { rule: "prefer-spread", owner: "a", reason: "stricter default" },
      ],
      { rules: { "no-var": "deny" } },
    );
    expect(gaps).toEqual([{ rule: "prefer-spread", kind: "missing", owner: "a" }]);
  });

  test("names an entry with a blank reason or with neither owner nor reason", () => {
    const gaps = checkRuleCoverage(
      [{ rule: "no-var", reason: "  " }, { rule: "prefer-spread" }],
      {},
    );
    expect(gaps).toEqual([
      { rule: "no-var", kind: "blank-reason" },
      { rule: "prefer-spread", kind: "blank-reason" },
    ]);
  });

  test("names a duplicate entry", () => {
    const gaps = checkRuleCoverage(
      [
        { rule: "no-var", owner: "a" },
        { rule: "eslint/no-var", owner: "b" },
      ],
      { rules: { "no-var": "deny" } },
    );
    expect(gaps).toEqual([{ rule: "no-var", kind: "duplicate", owner: "b" }]);
  });
});

describe("diffRules", () => {
  test("lists new, removed and changed rules", () => {
    const diff = diffRules(
      [
        { rule: "no-var", owner: "a" },
        { rule: "prefer-const", options: [1], owner: "a" },
        { rule: "local/app-only", reason: "specific to one app" },
      ],
      { rules: { "prefer-const": ["deny", [2]], "prefer-spread": "warn", "local/app-only": 2 } },
    );
    expect(diff).toEqual({
      added: ["prefer-spread"],
      removed: ["no-var"],
      changed: ["prefer-const"],
    });
  });
});
