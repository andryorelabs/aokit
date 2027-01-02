import { defineModule } from "@aokit/module";

/**
 * Native rules that the `oxc` baseline leaves off, plus `typescript-js/no-unused-vars`.
 */
const rules = {
  "import/no-anonymous-default-export": "warn",
  "typescript-js/no-unused-vars": [
    "warn",
    {
      vars: "all",
      args: "after-used",
      caughtErrors: "all",
      ignoreRestSiblings: false,
      reportUsedIgnorePattern: false,
    },
  ],
  "unicorn/catch-error-name": [
    "error",
    {
      name: "error",
      ignore: [],
    },
  ],
  "unicorn/consistent-assert": "error",
  "unicorn/consistent-date-clone": "error",
  "unicorn/consistent-empty-array-spread": "error",
  "unicorn/consistent-existence-index-check": "error",
  "unicorn/consistent-template-literal-escape": "error",
  "unicorn/error-message": "error",
  "unicorn/escape-case": "error",
  "unicorn/explicit-timer-delay": ["error", "always"],
  "unicorn/filename-case": [
    "error",
    {
      cases: {
        kebabCase: true,
        pascalCase: true,
      },
      ignore: ["^\\[.+\\]", "^\\(.+\\)"],
    },
  ],
  "unicorn/import-style": ["error", {}],
  "unicorn/max-nested-calls": [
    "error",
    {
      max: 3,
    },
  ],
  "unicorn/new-for-builtins": "error",
  "unicorn/no-anonymous-default-export": "error",
  "unicorn/no-array-callback-reference": "error",
  "unicorn/no-array-method-this-argument": "error",
  "unicorn/no-array-reduce": [
    "error",
    {
      allowSimpleOperations: false,
    },
  ],
  "unicorn/no-await-expression-member": "error",
  "unicorn/no-console-spaces": "error",
  "unicorn/no-document-cookie": "error",
  "unicorn/no-lonely-if": "error",
  "unicorn/no-magic-array-flat-depth": "error",
  "unicorn/no-negated-condition": "error",
  "unicorn/no-negation-in-equality-check": "error",
  "unicorn/no-new-buffer": "error",
  "unicorn/no-object-as-default-parameter": "error",
  "unicorn/no-process-exit": "error",
  "unicorn/no-static-only-class": "error",
  "unicorn/no-this-assignment": "error",
  "unicorn/no-typeof-undefined": [
    "error",
    {
      checkGlobalVariables: false,
    },
  ],
  "unicorn/no-unnecessary-array-flat-depth": "error",
  "unicorn/no-unnecessary-array-splice-count": "error",
  "unicorn/no-unnecessary-slice-end": "error",
  "unicorn/no-unreadable-array-destructuring": "error",
  "unicorn/no-unreadable-iife": "error",
  "unicorn/no-useless-collection-argument": "error",
  "unicorn/no-useless-iterator-to-array": "error",
  "unicorn/no-useless-promise-resolve-reject": "error",
  "unicorn/no-useless-switch-case": "error",
  "unicorn/no-zero-fractions": "error",
  "unicorn/numeric-separators-style": "error",
  "unicorn/prefer-array-flat": "error",
  "unicorn/prefer-array-index-of": "error",
  "unicorn/prefer-array-some": "error",
  "unicorn/prefer-at": [
    "error",
    {
      getLastElementFunctions: [],
      checkAllIndexAccess: false,
    },
  ],
  "unicorn/prefer-bigint-literals": "error",
  "unicorn/prefer-blob-reading-methods": "error",
  "unicorn/prefer-class-fields": "error",
  "unicorn/prefer-classlist-toggle": "error",
  "unicorn/prefer-code-point": "error",
  "unicorn/prefer-date-now": "error",
  "unicorn/prefer-dom-node-append": "error",
  "unicorn/prefer-dom-node-remove": "error",
  "unicorn/prefer-dom-node-text-content": "error",
  "unicorn/prefer-event-target": "error",
  "unicorn/prefer-includes": "error",
  "unicorn/prefer-keyboard-event-key": "error",
  "unicorn/prefer-logical-operator-over-ternary": "error",
  "unicorn/prefer-math-min-max": "error",
  "unicorn/prefer-math-trunc": "error",
  "unicorn/prefer-modern-dom-apis": "error",
  "unicorn/prefer-modern-math-apis": "error",
  "unicorn/prefer-module": "error",
  "unicorn/prefer-native-coercion-functions": "error",
  "unicorn/prefer-negative-index": "error",
  "unicorn/prefer-node-protocol": "error",
  "unicorn/prefer-number-coercion": "error",
  "unicorn/prefer-object-from-entries": [
    "error",
    {
      functions: [],
    },
  ],
  "unicorn/prefer-optional-catch-binding": "error",
  "unicorn/prefer-prototype-methods": "error",
  "unicorn/prefer-query-selector": [
    "error",
    {
      allowWithVariables: false,
    },
  ],
  "unicorn/prefer-reflect-apply": "error",
  "unicorn/prefer-regexp-test": "error",
  "unicorn/prefer-response-static-json": "error",
  "unicorn/prefer-single-call": [
    "error",
    {
      ignore: [],
    },
  ],
  "unicorn/prefer-spread": "error",
  "unicorn/prefer-string-replace-all": "error",
  "unicorn/prefer-string-slice": "error",
  "unicorn/prefer-string-trim-start-end": "error",
  "unicorn/prefer-structured-clone": [
    "error",
    {
      functions: [],
    },
  ],
  "unicorn/prefer-type-error": "error",
  "unicorn/relative-url-style": ["error", "never"],
  "unicorn/require-array-join-separator": "error",
  "unicorn/require-module-attributes": "error",
  "unicorn/require-number-to-fixed-digits-argument": "error",
  "unicorn/switch-case-braces": ["error", "always"],
  "unicorn/switch-case-break-position": "error",
  "unicorn/text-encoding-identifier-case": [
    "error",
    {
      withDash: false,
    },
  ],
  "unicorn/throw-new-error": "error",
};

/**
 * Rules for TypeScript files only, where `typescript-js/prefer-optional-chain` replaces the native
 * `typescript/prefer-optional-chain`.
 */
const typescriptOverride = {
  files: ["**/*.{ts,tsx,mts,cts}"],
  rules: {
    "eslint/no-var": "error",
    "eslint/prefer-const": ["error", { destructuring: "any", ignoreReadBeforeAssign: false }],
    "eslint/prefer-rest-params": "error",
    "eslint/prefer-spread": "error",
    "typescript-js/prefer-optional-chain": "error",
    "typescript/prefer-optional-chain": "off",
  },
};

/**
 * Turns off the native twin of `typescript-js/no-unused-vars`. An override is needed because the
 * baseline's own `rules` entry cannot be replaced by a contribution.
 */
const unusedVariablesOverride = {
  files: ["**/*"],
  rules: { "eslint/no-unused-vars": "off" },
};

export default defineModule({
  name: "oxlint-strict",
  version: "1.0.0",
  description: "Strict Oxlint rules, including typescript-eslint rules that run with types.",
  requires: ["lint", "ext:lint.js-plugins@^1", "ext:lint.rules@^1", "ext:lint.overrides@^1"],
  files: [
    {
      from: "files/type-information.mjs",
      to: "type-information.mjs",
      target: "config",
      ownership: "managed",
    },
    {
      from: "files/typescript-eslint-plugin.mjs.txt",
      to: "typescript-eslint-plugin.mjs",
      target: "config",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      typescript: { range: "npm:@typescript/typescript6@6.0.2", target: "config" },
      "typescript-eslint": { range: "catalog", target: "config" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## oxlint-strict\n\n- `bun run lint` also enforces strict `unicorn`, `eslint` and `import` rules.\n- `typescript-js/*` rules are typescript-eslint's and read types from the nearest `tsconfig.json`; a file outside it is linted without types.\n",
    },
    {
      op: "mergeJson",
      extensionPoint: "lint.js-plugins",
      range: "^1",
      value: [{ name: "typescript-js", specifier: "./typescript-eslint-plugin.mjs" }],
    },
    { op: "mergeJson", extensionPoint: "lint.rules", range: "^1", value: rules },
    {
      op: "mergeJson",
      extensionPoint: "lint.overrides",
      range: "^1",
      value: [typescriptOverride, unusedVariablesOverride],
    },
  ],
});
