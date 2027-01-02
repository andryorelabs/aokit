import { defineModule } from "@aokit/module";

const severities = (severity: "error" | "warn" | "off", rules: readonly string[]) =>
  Object.fromEntries(rules.map((rule) => [rule, severity]));

const accessibilityErrors = [
  "jsx-a11y/role-supports-aria-props",
  "jsx-a11y/anchor-has-content",
  "jsx-a11y/anchor-is-valid",
  "jsx-a11y/aria-activedescendant-has-tabindex",
  "jsx-a11y/aria-props",
  "jsx-a11y/aria-proptypes",
  "jsx-a11y/aria-role",
  "jsx-a11y/aria-unsupported-elements",
  "jsx-a11y/autocomplete-valid",
  "jsx-a11y/click-events-have-key-events",
  "jsx-a11y/heading-has-content",
  "jsx-a11y/html-has-lang",
  "jsx-a11y/iframe-has-title",
  "jsx-a11y/img-redundant-alt",
  "jsx-a11y/label-has-associated-control",
  "jsx-a11y/media-has-caption",
  "jsx-a11y/mouse-events-have-key-events",
  "jsx-a11y/no-access-key",
  "jsx-a11y/no-autofocus",
  "jsx-a11y/no-distracting-elements",
  "jsx-a11y/role-has-required-aria-props",
  "jsx-a11y/scope",
  "jsx-a11y/tabindex-no-positive",
];

const reactErrors = [
  "react/error-boundaries",
  "react/globals",
  "react/immutability",
  "react/refs",
  "react/set-state-in-effect",
  "react/set-state-in-render",
  "react/static-components",
  "react/use-memo",
  "react/jsx-key",
  "react/display-name",
  "react/jsx-no-comment-textnodes",
  "react/jsx-no-duplicate-props",
  "react/jsx-no-undef",
  "react/no-children-prop",
  "react/no-danger-with-children",
  "react/no-direct-mutation-state",
  "react/no-find-dom-node",
  "react/no-is-mounted",
  "react/no-render-return-value",
  "react/no-string-refs",
  "react/no-unescaped-entities",
  "react/require-render-return",
  "react/rules-of-hooks",
];

const reactWarnings = [
  "react/exhaustive-deps",
  "react/incompatible-library",
  "react/unsupported-syntax",
];

/**
 * Rules the `oxc` categories turn on once the `react` and `jsx-a11y` plugins load, which the
 * reference set does not enforce or enforces through a jsPlugin.
 */
const categoryRulesTurnedOff = [
  "jsx-a11y/control-has-associated-label",
  "jsx-a11y/lang",
  "jsx-a11y/no-aria-hidden-on-focusable",
  "jsx-a11y/no-interactive-element-to-noninteractive-role",
  "jsx-a11y/no-noninteractive-tabindex",
  "jsx-a11y/no-redundant-roles",
  "jsx-a11y/prefer-tag-over-role",
  "react/capitalized-calls",
  "react/exhaustive-effect-dependencies",
  "react/forward-ref-uses-ref",
  "react/hooks",
  "react/iframe-missing-sandbox",
  "react/jsx-no-constructed-context-values",
  "react/jsx-no-script-url",
  "react/jsx-props-no-spread-multi",
  "react/memo-dependencies",
  "react/no-array-index-key",
  "react/no-deriving-state-in-effects",
  "react/no-did-mount-set-state",
  "react/no-did-update-set-state",
  "react/no-namespace",
  "react/no-object-type-as-default-prop",
  "react/no-this-in-sfc",
  "react/no-unsafe",
  "react/no-unstable-nested-components",
  "react/no-will-update-set-state",
  "react/preserve-manual-memoization",
  "react/purity",
  "react/react-in-jsx-scope",
  "react/style-prop-object",
  "react/void-dom-elements-no-children",
  "react/void-use-memo",
];

const listRoles = ["listbox", "menu", "menubar", "radiogroup", "tablist", "tree", "treegrid"];
const dialogHandlers = ["onKeyUp", "onKeyDown", "onKeyPress"];
const loadHandlers = ["onError", "onLoad"];
const interactionHandlers = ["onMouseDown", "onMouseUp", "onKeyPress", "onKeyDown", "onKeyUp"];

const accessibilityOptions = {
  "jsx-a11y/alt-text": ["error", { elements: ["img"], img: ["Image"] }],
  "jsx-a11y/interactive-supports-focus": [
    "error",
    {
      tabbable: ["button", "checkbox", "link", "searchbox", "spinbutton", "switch", "textbox"],
    },
  ],
  "jsx-a11y/no-noninteractive-element-interactions": [
    "error",
    {
      handlers: ["onClick", ...loadHandlers, ...interactionHandlers],
      alert: dialogHandlers,
      body: loadHandlers,
      dialog: dialogHandlers,
      iframe: loadHandlers,
      img: loadHandlers,
    },
  ],
  "jsx-a11y/no-noninteractive-element-to-interactive-role": [
    "error",
    {
      ul: listRoles,
      ol: listRoles,
      li: ["menuitem", "menuitemradio", "menuitemcheckbox", "option", "row", "tab", "treeitem"],
      table: ["grid"],
      td: ["gridcell"],
      fieldset: ["radiogroup", "presentation"],
    },
  ],
  "jsx-a11y/no-static-element-interactions": [
    "error",
    { allowExpressionValues: true, handlers: ["onClick", ...interactionHandlers] },
  ],
};

const jsPluginRules = {
  "jsx-a11y-js/no-interactive-element-to-noninteractive-role": [
    "error",
    { tr: ["none", "presentation"], canvas: ["img"] },
  ],
  "jsx-a11y-js/no-noninteractive-tabindex": [
    "error",
    { tags: [], roles: ["tabpanel"], allowExpressionValues: true },
  ],
  "jsx-a11y-js/no-redundant-roles": "error",
  ...severities("error", [
    "react-hooks-js/config",
    "react-hooks-js/gating",
    "react-hooks-js/preserve-manual-memoization",
    "react-hooks-js/purity",
  ]),
};

const rules = {
  ...severities("off", categoryRulesTurnedOff),
  ...severities("error", [...accessibilityErrors, ...reactErrors]),
  ...severities("warn", reactWarnings),
  ...accessibilityOptions,
  ...jsPluginRules,
};

export default defineModule({
  name: "oxlint-react",
  version: "1.0.0",
  description: "React, React Compiler and accessibility rules for Oxlint.",
  requires: ["web:react", "ext:lint.plugins@^1", "ext:lint.js-plugins@^1", "ext:lint.rules@^1"],
  deps: {
    devDependencies: {
      "eslint-plugin-jsx-a11y": { range: "catalog" },
      "eslint-plugin-react-hooks": { range: "catalog" },
    },
  },
  ops: [
    { op: "mergeJson", extensionPoint: "lint.plugins", range: "^1", value: ["react", "jsx-a11y"] },
    {
      op: "mergeJson",
      extensionPoint: "lint.js-plugins",
      range: "^1",
      value: [
        { name: "react-hooks-js", specifier: "eslint-plugin-react-hooks" },
        { name: "jsx-a11y-js", specifier: "eslint-plugin-jsx-a11y" },
      ],
    },
    { op: "mergeJson", extensionPoint: "lint.rules", range: "^1", value: rules },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## oxlint-react\n\n- Oxlint owns the React, hooks, React Compiler and accessibility rules: `bun run lint`.\n- With `eslint-react`, ESLint repeats some of them and adds more; if they disagree, follow Oxlint.\n",
    },
  ],
});
