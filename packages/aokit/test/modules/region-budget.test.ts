import { describe, expect, test } from "bun:test";

import { contentLines } from "../../../../tools/registry-build/region-budget.ts";
import type { LayoutName } from "../../src/engine/layout.ts";
import { buildSelection } from "./support/index.ts";

/** The reference SaaS set: a full Next.js product with every agent and test layer Module. */
const referenceSaasSet = [
  "next",
  "next-intl",
  "next-themes",
  "fontsource",
  "tailwind4",
  "base-ui",
  "shadcn",
  "shadcn-lint",
  "prisma",
  "postgres-compose",
  "better-auth",
  "dotenvx",
  "posthog",
  "react-email",
  "resend",
  "trigger-dev",
  "docker",
  "coolify",
  "oxc",
  "eslint",
  "eslint-react",
  "knip",
  "husky",
  "commitlint",
  "lint-staged",
  "github-ci",
  "renovate",
  "repo-docs",
  "adr-docs",
  "release-skills",
  "agent-setup",
  "agent-hooks",
  "codex",
  "emet",
  "bun-test",
  "vitest-browser",
  "integration-tests",
  "playwright",
  "axe",
] as const;

const basicLibrarySet = ["tsdown", "oxc", "knip", "bun-test"] as const;

const newModules = [
  "agent-setup",
  "agent-hooks",
  "codex",
  "emet",
  "vitest-browser",
  "integration-tests",
];

async function render(selection: readonly string[], layout: LayoutName) {
  const built = await buildSelection(selection, layout);
  if (!built.ok) throw new Error(built.error.message);
  return { agents: String(built.plan.vfs.read("AGENTS.md")), lockfile: built.lockfile };
}

describe.each(["single", "monorepo"] as const)("AGENTS.md budget (%s)", (layout) => {
  test("the reference SaaS set has at most 200 content lines", async () => {
    const { agents } = await render(referenceSaasSet, layout);
    for (const name of referenceSaasSet) expect(agents).toContain(`aokit:begin ${name}:`);
    expect(contentLines(agents)).toBeLessThanOrEqual(200);
  });

  test("a basic library has at most 60 content lines and nothing from the new Modules", async () => {
    const { agents, lockfile } = await render(basicLibrarySet, layout);
    const owners = new Set(Object.values(lockfile.files).flatMap((file) => file.owners));
    expect(contentLines(agents)).toBeLessThanOrEqual(60);
    expect(owners).toContain("tsdown");
    for (const name of newModules) {
      expect(owners).not.toContain(name);
      expect(agents).not.toContain(`aokit:begin ${name}:`);
    }
  });
});
