import { defineModule } from "@aokit/module";

export default defineModule({
  name: "axe",
  version: "1.1.0",
  description: "Accessibility checks with axe-core for your Playwright end-to-end tests.",
  provides: [{ capability: "a11y-test", cardinality: { max: 1 } }],
  requires: ["e2e"],
  files: [
    {
      from: "files/e2e/accessibility.ts",
      to: "e2e/accessibility.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/e2e/accessibility-report.ts",
      to: "e2e/accessibility-report.ts",
      target: "root",
      ownership: "managed",
    },
    { from: "files/e2e/a11y.e2e.ts.txt", to: "e2e/a11y.e2e.ts", target: "root", ownership: "seed" },
    { from: "files/ACCESSIBILITY.md", to: "ACCESSIBILITY.md", target: "root", ownership: "seed" },
  ],
  deps: {
    devDependencies: {
      "@axe-core/playwright": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## axe\n\n- Check each page and changed state with `expectAccessible(page)` from `e2e/accessibility.ts`.\n- Fix a violation at any impact; exempt a rule only with a reason.\n- Automated checks are partial: do the manual checks in `ACCESSIBILITY.md` for new UI.\n",
    },
  ],
});
