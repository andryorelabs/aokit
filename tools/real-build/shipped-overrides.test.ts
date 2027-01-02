import { expect, test } from "bun:test";

import oxlintStrict from "../../registry-src/oxlint-strict/module.ts";

/**
 * `lefthook` and `husky` ship the same `scripts/pre-push.ts` byte for byte (spec S2), and `husky` is
 * not edited, so the rules that file breaks are off for it alone instead of fixed in the code.
 */
test("oxlint-strict turns off exactly the rules the shipped pre-push script breaks", () => {
  const overrides = oxlintStrict.ops.flatMap((op) =>
    op.op === "mergeJson" && op.extensionPoint === "lint.overrides" ? [op.value] : [],
  );
  expect(overrides.flat()).toContainEqual({
    files: ["**/scripts/pre-push.ts"],
    rules: {
      "unicorn-js/consistent-boolean-name": "off",
      "unicorn-js/name-replacements": "off",
      "unicorn-js/no-duplicate-loops": "off",
      "unicorn-js/no-negated-array-predicate": "off",
      "unicorn-js/prefer-split-limit": "off",
      "unicorn-js/single-line-block-comment-style": "off",
    },
  });
});

/**
 * A `husky` Project gets the published `commitlint` files byte for byte (spec S2), so the rules
 * those files break are off for them alone instead of fixed in the code.
 */
test("oxlint-strict turns off exactly the rules the shipped commitlint files break", () => {
  const overrides = oxlintStrict.ops.flatMap((op) =>
    op.op === "mergeJson" && op.extensionPoint === "lint.overrides" ? [op.value] : [],
  );
  expect(overrides.flat()).toContainEqual({
    files: ["**/commitlint.config.mjs"],
    rules: { "import/no-anonymous-default-export": "off" },
  });
  expect(overrides.flat()).toContainEqual({
    files: ["**/scripts/lint-commits.ts"],
    rules: {
      "unicorn-js/name-replacements": "off",
      "unicorn-js/no-incorrect-template-string-interpolation": "off",
      "unicorn-js/prefer-simple-condition-first": "off",
      "unicorn-js/prefer-ternary": "off",
      "unicorn-js/single-line-block-comment-style": "off",
    },
  });
});
