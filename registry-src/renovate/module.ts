import { defineModule } from "@aokit/module";

export default defineModule({
  name: "renovate",
  version: "1.2.0",
  description: "Automated dependency update pull requests with Renovate.",
  provides: [{ capability: "dep-updates", cardinality: { max: 1 } }],
  answers: {
    trunk: {
      type: "select",
      message: "Trunk branch that pull requests target",
      choices: ["main", "develop"],
      default: "main",
    },
  },
  files: [
    { from: "files/renovate.json", to: "renovate.json", target: "root", ownership: "managed" },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## renovate\n\nOn Mondays Renovate opens dependency update pull requests against the trunk, `{{trunk}}`.\n\nThe policy is `renovate.json` at the Project root. Major updates and toolchain pin groups are never automerged, and `typescript` stays below 7.\n",
    },
    {
      op: "mergeJson",
      extensionPoint: "renovate.rules",
      range: "^1",
      value: [
        {
          groupName: "next",
          matchPackageNames: ["next", "eslint-config-next", "@next/**"],
        },
      ],
      when: "web:app-router",
    },
    {
      op: "mergeJson",
      extensionPoint: "renovate.rules",
      range: "^1",
      value: [
        {
          groupName: "prisma",
          matchPackageNames: ["prisma", "@prisma/**"],
        },
      ],
      when: "orm:prisma",
    },
    {
      op: "mergeJson",
      extensionPoint: "renovate.rules",
      range: "^1",
      value: [
        {
          groupName: "vitest",
          matchPackageNames: ["vitest", "vitest-browser-react", "@vitest/**"],
        },
      ],
      when: "test-runner:vitest",
    },
    {
      op: "mergeJson",
      extensionPoint: "renovate.rules",
      range: "^1",
      value: [
        {
          groupName: "playwright",
          matchPackageNames: ["playwright", "@playwright/test", "@axe-core/playwright"],
        },
      ],
      when: "e2e",
    },
  ],
  extensionPoints: [
    {
      name: "renovate.rules",
      version: "1.0.0",
      target: "root",
      kind: "json",
      anchor: "/packageRules",
      file: "renovate.json",
    },
  ],
});
