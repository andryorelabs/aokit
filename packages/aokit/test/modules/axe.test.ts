import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const selection = ["vite-react", "playwright", "axe"];

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

/** Records the tags it was asked for and answers with the violations the test planted. */
const axeStub = `
export default class AxeBuilder {
  withTags(tags) {
    globalThis.axeTags = tags;
    return this;
  }
  async analyze() {
    return { violations: globalThis.axeViolations };
  }
}
`;

const helperSchema = z.object({
  expectAccessible: z.custom<(page: object, options?: object) => Promise<void>>(
    (value) => typeof value === "function",
  ),
});

let directory = "";

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "aokit-axe-"));
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  await Promise.all(
    ["e2e/accessibility.ts", "e2e/accessibility-report.ts"].map((file) =>
      Bun.write(join(directory, file), String(built.plan.vfs.read(file))),
    ),
  );
  await Bun.write(join(directory, "node_modules/@axe-core/playwright/index.js"), axeStub);
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

function violation(id: string, impact: string | null, target = "#main") {
  return {
    id,
    impact,
    help: `Fix ${id}`,
    helpUrl: `https://example.test/rules/${id}`,
    nodes: [{ target: [target] }],
  };
}

async function runHelper(violations: unknown[], options?: object): Promise<string | undefined> {
  Object.assign(globalThis, { axeViolations: violations });
  const module: unknown = await import(join(directory, "e2e/accessibility.ts"));
  const { expectAccessible } = helperSchema.parse(module);
  try {
    await expectAccessible({}, options);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

test("expectAccessible asks for WCAG 2.0 to 2.2 A and AA plus best practice", async () => {
  expect(await runHelper([])).toBeUndefined();
  expect(Reflect.get(globalThis, "axeTags")).toEqual([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22a",
    "wcag22aa",
    "best-practice",
  ]);
});

test.each(["minor", "moderate", "serious", "critical", null])(
  "expectAccessible fails on a %s violation with rule, element and help link",
  async (impact) => {
    const message = await runHelper([violation("color-contrast", impact, "#hero")]);
    expect(message).toContain(`[${impact ?? "unknown"}] color-contrast: Fix color-contrast`);
    expect(message).toContain("element: #hero");
    expect(message).toContain("https://example.test/rules/color-contrast");
  },
);

test("expectAccessible lists every element, including shadow DOM paths", async () => {
  const found = {
    ...violation("label", "critical"),
    nodes: [{ target: ["#a"] }, { target: [["my-host", "input"]] }],
  };
  const message = await runHelper([found]);
  expect(message).toContain("element: #a");
  expect(message).toContain("element: my-host input");
});

test("expectAccessible lets an exempted rule through and keeps the others", async () => {
  const exemptions = [{ rule: "region", reason: "The widget is third party." }];
  expect(await runHelper([violation("region", "moderate")], { exemptions })).toBeUndefined();
  const message = await runHelper(
    [violation("region", "moderate"), violation("label", "critical")],
    { exemptions },
  );
  expect(message).toContain("label");
  expect(message).not.toContain("region");
});

test.each([
  { rule: "region", reason: "" },
  { rule: "region", reason: "   " },
  { rule: "region" },
  { rule: "", reason: "Known." },
])("expectAccessible rejects the exemption %j even with nothing to report", async (exemption) => {
  const message = await runHelper([], { exemptions: [exemption] });
  expect(message).toContain("exemption");
});

test.each(["single", "monorepo"] as const)(
  "axe writes the helper, the starter spec and ACCESSIBILITY.md (%s)",
  async (layout) => {
    const built = await buildSelection(selection, layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    expect(vfs.has("e2e/accessibility.ts")).toBe(true);
    expect(vfs.has("e2e/accessibility-report.ts")).toBe(true);
    const spec = String(vfs.read("e2e/a11y.e2e.ts"));
    expect(spec).toContain('from "./fixtures"');
    expect(spec).toContain("expectAccessible(page)");
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.scripts["test:e2e"]).toBe("playwright test --grep-invert @quarantine");
    expect(manifest.devDependencies["@axe-core/playwright"]).toBe("^4.14.0");
    expect(manifest.devDependencies["@playwright/test"]).toBe("^1.65.0");
  },
);

test("ACCESSIBILITY.md states the limit of automated checks and lists manual ones", async () => {
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  const guide = String(built.plan.vfs.read("ACCESSIBILITY.md"));
  expect(guide).toContain("Automated checks find only part of the problems");
  for (const check of ["Keyboard", "Focus", "Screen reader", "Zoom", "Reduced motion"]) {
    expect(guide).toContain(check);
  }
});

test("axe appends its agents Region", async () => {
  const built = await buildSelection(selection, "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("## axe");
  expect(agents).toContain("expectAccessible");
  expect(agents).toContain("## playwright");
});

test("axe without e2e fails resolution", async () => {
  const built = await buildSelection(["axe"], "single");
  expect(built.ok).toBe(false);
  if (!built.ok) expect(built.error.message).toContain("e2e");
});
