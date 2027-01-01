import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

/** A `@playwright/test` with only what the fixtures use; `extend` hands the fixtures back. */
const playwrightStub = `
import { expect as bunExpect } from "bun:test";
export const expect = bunExpect;
export const test = { extend: (fixtures) => ({ fixtures }) };
`;

/**
 * Runs the generated auto fixture around a test that emits `events` on its browser context, and
 * returns what the fixture rejected with.
 */
const harness = `
import { test as suite } from "./e2e/fixtures.ts";

const events = JSON.parse(process.env.EVENTS);
const listeners = {};
const context = { on: (name, listener) => (listeners[name] ??= []).push(listener) };
const emitters = {
  console: ({ text, url, type = "error" }) => ({
    type: () => type,
    text: () => text,
    location: () => ({ url }),
  }),
  weberror: ({ text, url }) => ({
    error: () => new Error(text),
    page: () => ({ url: () => url }),
  }),
  response: ({ status, url }) => ({ status: () => status, url: () => url }),
};

const [fixture, options] = Object.values(suite.fixtures)[0];
if (options.auto !== true) throw new Error("the fixture is not automatic");

let failure = "";
try {
  await fixture({ context, baseURL: "http://localhost:5173" }, async () => {
    for (const event of events) {
      for (const listener of listeners[event.name] ?? []) listener(emitters[event.name](event));
    }
  });
} catch (error) {
  failure = String(error.message);
}
console.log(JSON.stringify({ failure }));
`;

interface BrowserEvent {
  name: "console" | "weberror" | "response";
  url: string;
  text?: string;
  status?: number;
  type?: string;
}

const resultSchema = z.object({ failure: z.string() });

async function runFixture(
  events: BrowserEvent[],
  allowlist?: { pattern: string; reason: string }[],
) {
  const built = await buildSelection(["vite-react", "playwright"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const directory = await mkdtemp(join(tmpdir(), "aokit-playwright-fixtures-"));
  try {
    await Promise.all(
      vfs.paths().map((path) => Bun.write(join(directory, path), String(vfs.read(path)))),
    );
    await Bun.write(join(directory, "node_modules/@playwright/test/index.js"), playwrightStub);
    if (allowlist !== undefined) {
      await Bun.write(
        join(directory, "e2e/allowlist.ts"),
        `export const allowlist = ${JSON.stringify(allowlist)};\n`,
      );
    }
    await Bun.write(join(directory, "run.test.ts"), harness);
    const child = Bun.spawn([process.execPath, "--no-env-file", "run.test.ts"], {
      cwd: directory,
      env: { PATH: process.env.PATH ?? "", EVENTS: JSON.stringify(events) },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(stderr);
    return resultSchema.parse(JSON.parse(stdout)).failure;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const home = "http://localhost:5173/";

test("a test with no browser problem passes", async () => {
  const failure = await runFixture([
    { name: "console", type: "warning", text: "careful", url: home },
    { name: "response", status: 302, url: home },
  ]);
  expect(failure).toBe("");
});

test.each([
  ["a console error", { name: "console", text: "boom-console", url: home }],
  ["a page error", { name: "weberror", text: "boom-page", url: home }],
  ["a same-origin 400", { name: "response", status: 400, url: `${home}boom-400` }],
  ["a same-origin 500", { name: "response", status: 500, url: `${home}boom-500` }],
  [
    "a same-origin network failure",
    { name: "console", text: "Failed to load resource: net::boom-reset", url: home },
  ],
] as const)("%s fails the test", async (_label, event) => {
  expect(await runFixture([event])).toContain("boom");
});

test("cross-origin failures do not fail the test", async () => {
  const other = "https://cdn.example/missing.js";
  const failure = await runFixture([
    { name: "response", status: 500, url: other },
    {
      name: "console",
      text: "Failed to load resource: the server responded with a status of 500 ()",
      url: other,
    },
  ]);
  expect(failure).toBe("");
});

test("an allowlist entry with a reason lets its problem through", async () => {
  const event = { name: "response", status: 404, url: `${home}avatar.png` } as const;
  const failure = await runFixture(
    [event],
    [{ pattern: "avatar.png", reason: "seeded users have no avatar" }],
  );
  expect(failure).toBe("");
});

test.each([
  ["reason", { pattern: "avatar.png", reason: " " }],
  ["pattern", { pattern: "", reason: "known" }],
])("an allowlist entry with an empty %s is rejected", async (field, entry) => {
  expect(await runFixture([], [entry])).toContain(`empty ${field}`);
});

test("the smoke spec uses the shared fixtures", async () => {
  const built = await buildSelection(["vite-react", "playwright"], "monorepo");
  if (!built.ok) throw new Error(built.error.message);
  expect(String(built.plan.vfs.read("e2e/smoke.e2e.ts"))).toContain('from "./fixtures"');
  expect(String(built.plan.vfs.read("e2e/fixtures.ts"))).toContain("matchProblem");
});

/** What `playwright.config.ts` imports, so knip can load it and find the specs it names. */
const knipStub = "export const defineConfig = (config) => config; export const devices = {};\n";

const knipReportSchema = z.object({ issues: z.array(z.object({ file: z.string() })) });

test.each(["next", "vite-react", "astro"] as const)(
  "knip reports no unused export in the e2e files of a %s Project",
  async (base) => {
    const built = await buildSelection([base, "playwright", "oxc", "knip"], "single");
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const directory = await mkdtemp(join(tmpdir(), "aokit-playwright-knip-"));
    try {
      await Promise.all(
        vfs.paths().map((path) => Bun.write(join(directory, path), String(vfs.read(path)))),
      );
      const stub = join(directory, "node_modules/@playwright/test");
      await Bun.write(join(stub, "package.json"), '{ "type": "module", "main": "index.js" }');
      await Bun.write(join(stub, "index.js"), knipStub);
      const knip = join(import.meta.dir, "../../../../node_modules/knip/bin/knip.js");
      const child = Bun.spawn(
        [process.execPath, knip, "--include", "exports,types", "--reporter", "json"],
        { cwd: directory, stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (stdout === "" || stderr.includes("Error loading playwright.config.ts")) {
        throw new Error(stderr);
      }
      const { issues } = knipReportSchema.parse(JSON.parse(stdout));
      expect(issues.filter(({ file }) => file.startsWith("e2e/"))).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
