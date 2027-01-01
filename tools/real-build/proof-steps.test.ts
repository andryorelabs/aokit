import { describe, expect, test } from "bun:test";

import { planSteps } from "./plan.ts";

describe("planSteps proof steps", () => {
  test("adds the docs, dev server and test steps a Project calls for", () => {
    const steps = planSteps(["AGENTS.md", "package.json", "apps/web/package.json"], {
      "package.json": {
        scripts: { dev: "next dev", "test:browser": "vitest", "test:integration": "bun test" },
      },
      "apps/web/package.json": {
        dependencies: { next: "catalog:" },
        devDependencies: { playwright: "catalog:" },
      },
    });
    expect(steps.map((step) => step.name)).toEqual([
      "install",
      "docs-pointers",
      "dev-agent-files",
      "test-browser",
      "test-integration",
    ]);
    expect(steps.find((step) => step.name === "test-browser")?.cwd).toBe("apps/web");
  });

  test("starts no dev server without Next and runs no test step without its script", () => {
    const steps = planSteps(["package.json"], {
      "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "1" } },
    });
    expect(steps.map((step) => step.name)).toEqual(["install"]);
  });
});
