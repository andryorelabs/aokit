import { defineModule } from "@aokit/module";

const errorRules = [
  "inline-script-id",
  "no-assign-module-variable",
  "no-document-import-in-page",
  "no-duplicate-head",
  "no-head-import-in-document",
  "no-html-link-for-pages",
  "no-script-component-in-head",
  "no-sync-scripts",
];

const warnRules = [
  "google-font-display",
  "google-font-preconnect",
  "next-script-for-ga",
  "no-async-client-component",
  "no-before-interactive-script-outside-document",
  "no-css-tags",
  "no-head-element",
  "no-img-element",
  "no-page-custom-font",
  "no-styled-jsx-in-document",
  "no-title-in-document-head",
  "no-typos",
  "no-unwanted-polyfillio",
];

const rules = Object.fromEntries([
  ...errorRules.map((rule) => [`nextjs/${rule}`, "error"] as const),
  ...warnRules.map((rule) => [`nextjs/${rule}`, "warn"] as const),
  ["next-js/no-location-assign-relative-destination", "warn"] as const,
]);

export default defineModule({
  name: "oxlint-next",
  version: "1.0.0",
  description: "Next.js rules for Oxlint.",
  requires: [
    "web:app-router",
    "ext:lint.plugins@^1",
    "ext:lint.js-plugins@^1",
    "ext:lint.rules@^1",
  ],
  deps: {
    devDependencies: {
      "@next/eslint-plugin-next": { range: "catalog" },
    },
  },
  ops: [
    { op: "mergeJson", extensionPoint: "lint.plugins", range: "^1", value: ["nextjs"] },
    {
      op: "mergeJson",
      extensionPoint: "lint.js-plugins",
      range: "^1",
      value: [{ name: "next-js", specifier: "@next/eslint-plugin-next" }],
    },
    { op: "mergeJson", extensionPoint: "lint.rules", range: "^1", value: rules },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## oxlint-next\n\n- `bun run lint` also checks the Next.js rules; fix findings in the code.\n",
    },
  ],
});
