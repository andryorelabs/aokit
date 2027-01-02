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

describe("planSteps rule steps", () => {
  test("checks, commits through the hooks and proves the backend of a tsrs Project", () => {
    const files = [
      "apps/web/next.config.ts",
      "commitlint.config.mjs",
      "lefthook.yml",
      "package.json",
      "packages/config/typescript-eslint-plugin.mjs",
    ];
    const steps = planSteps(files, {
      "package.json": { scripts: { check: "bun run lint", "typecheck:tsrs": "tsrs --noEmit" } },
    });
    const names = steps.filter((step) => step.kind !== "typecheck").map((step) => step.name);
    expect(names).toEqual([
      "install",
      "check",
      "typecheck:tsrs",
      "rule-fixtures",
      "hooks-commit",
      "type-aware-backend",
    ]);
    expect(steps.find((step) => step.name === "rule-fixtures")?.cwd).toBe("apps/web");
  });

  test("adds none of them to a Project without tsrs or lefthook", () => {
    const steps = planSteps(["commitlint.config.mjs", "package.json"], {
      "package.json": { scripts: { check: "bun run lint" } },
    });
    expect(steps.map((step) => step.name)).toEqual(["install"]);
  });
});
