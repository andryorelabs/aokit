import { expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import { coreOwner, renderHeader, writeAgentFiles } from "../../src/engine/agent-files.ts";
import { type EngineContext, Vfs, buildPlan } from "../../src/engine/index.ts";
import { parseRegions } from "../../src/patchers/markdown/regions.ts";
import { assembleLockfile } from "../../src/pipeline/assemble.ts";

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

const registry = { name: "official", source: "x", release: "2026.11.2", minCliVersion: "0.0.0" };

test("the header lists the Layout, every Target with its monorepo path, and the commands", () => {
  const header = renderHeader("monorepo");
  expect(header).toContain("`monorepo` Layout");
  expect(header).toMatch(/\| `web`\s+\| `apps\/web`\s+\|/);
  expect(header).toMatch(/\| `db`\s+\| `packages\/db`\s+\|/);
  for (const command of ["aokit add", "aokit check", "aokit doctor", "aokit mcp init"]) {
    expect(header).toContain(`\`${command}\``);
  }
  expect(header).toContain("Do not edit inside aokit markers");
});

const both = { check: "bun run lint", test: "bun test" };
const layouts = ["single", "monorepo"] as const;

function sectionsOf(header: string): string[] {
  return header.split("\n").filter((line) => line.startsWith("## "));
}

test.each(layouts)("the first section names the check and test commands (%s)", (layout) => {
  const header = renderHeader(layout, both);
  expect(sectionsOf(header)[0]).toBe("## Before you finish");
  expect(header).toContain("`bun run check`");
  expect(header).toContain("`bun run test`");
  expect(header.split("\n").filter((line) => line.trim() !== "").length).toBeLessThanOrEqual(25);
});

test("the first section names only the scripts that exist", () => {
  const checkOnly = renderHeader("single", { check: "bun run lint" });
  expect(checkOnly).toContain("`bun run check`");
  expect(checkOnly).not.toContain("`bun run test`");
  const testOnly = renderHeader("single", { test: "bun test" });
  expect(testOnly).toContain("`bun run test`");
  expect(testOnly).not.toContain("`bun run check`");
});

test.each(layouts)("the section is omitted without a check or test script (%s)", (layout) => {
  const header = renderHeader(layout, { build: "bun build" });
  expect(header).not.toContain("Before you finish");
});

test("the Target table is rendered only for monorepo", () => {
  const header = renderHeader("single");
  expect(header).toContain("`single` Layout");
  expect(header).not.toContain("| Target");
});

test("buildPlan reads the composed scripts into the header", async () => {
  const plan = await buildPlan({
    modules: [
      {
        manifest: parseManifest({
          name: "solo",
          version: "1.0.0",
          description: "Fixture Module.",
          files: [{ from: "package.json", to: "package.json", target: "root" }],
        }),
        readFile: () => JSON.stringify({ scripts: { typecheck: "tsc", test: "bun test" } }),
      },
    ],
    layout: "single",
    answers: {},
    context,
  });
  const agents = String(plan.vfs.read("AGENTS.md"));
  expect(sectionsOf(agents)[0]).toBe("## Before you finish");
  expect(agents).toContain("`bun run check`");
  expect(agents).toContain("`bun run test`");
  expect(parseRegions(agents).map((span) => span.id)).toEqual(["aokit:header"]);
});

test("writeAgentFiles puts aokit:header first in AGENTS.md and @AGENTS.md in CLAUDE.md", () => {
  const vfs = Vfs.empty();
  writeAgentFiles(vfs, "single");
  expect(parseRegions(String(vfs.read("AGENTS.md"))).map((span) => span.id)).toEqual([
    "aokit:header",
  ]);
  const claude = parseRegions(String(vfs.read("CLAUDE.md")));
  expect(claude.map((span) => [span.id, span.body])).toEqual([["aokit:claude", "\n@AGENTS.md"]]);
});

test("buildPlan records Provenance aokit and the Lockfile owner aokit, managed", async () => {
  const plan = await buildPlan({
    modules: [
      {
        manifest: parseManifest({ name: "solo", version: "1.0.0", description: "Fixture Module." }),
        readFile: () => "",
      },
    ],
    layout: "single",
    answers: {},
    context,
  });
  for (const path of ["AGENTS.md", "CLAUDE.md"]) {
    const change = plan.changes.find((candidate) => candidate.path === path);
    expect(change?.provenance.map((entry) => entry.module)).toContain(coreOwner);
  }
  const lockfile = assembleLockfile({ plan, modules: [], layout: "single", registry, deps: {} });
  expect(lockfile.files["AGENTS.md"]).toMatchObject({ owners: ["aokit"], mode: "managed" });
  expect(lockfile.files["CLAUDE.md"]).toMatchObject({ owners: ["aokit"], mode: "managed" });
});

test("the Lockfile hash of AGENTS.md covers only its Regions", async () => {
  const plan = await buildPlan({ modules: [], layout: "single", answers: {}, context });
  const before = assembleLockfile({ plan, modules: [], layout: "single", registry, deps: {} });
  const noted = Vfs.empty();
  noted.write("AGENTS.md", `${String(plan.vfs.read("AGENTS.md"))}\nmy notes\n`);
  noted.write("CLAUDE.md", String(plan.vfs.read("CLAUDE.md")));
  const after = assembleLockfile({
    plan: { ...plan, vfs: noted },
    modules: [],
    layout: "single",
    registry,
    deps: {},
    previousFiles: before.files,
  });
  expect(after.files["AGENTS.md"]?.hash).toBe(before.files["AGENTS.md"]?.hash);
});
