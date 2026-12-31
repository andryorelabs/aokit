import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import { findUnreachableDocs } from "../../../../registry-src/adr-docs/files/scripts/docs-index.ts";
import emet from "../../../../registry-src/emet/module.ts";
import { parseAnswers } from "../../src/project/answers.ts";
import { buildSelection } from "./support/index.ts";

const configPath = "emet.config.json";
const agentDocs = ["codebase", "domain", "emet", "issue-tracker", "triage-labels"].map(
  (name) => `docs/agents/${name}.md`,
);
const layouts = ["single", "monorepo"] as const;
const trackers = ["linear", "github"] as const;

/**
 * A committed copy of the parts of the hosted schema that the seeded config uses. Objects are
 * strict, so a field the copy does not list, such as a deprecated one, fails.
 */
const modelChoice = z.strictObject({
  model: z.string().min(1),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
});

const configSchema = z.strictObject({
  $schema: z.literal("https://emet.andryore.dev/schema/emet.config.schema.json"),
  version: z.literal(1),
  repo: z.strictObject({ trunk: z.string().min(1), remote: z.string().min(1) }),
  ticket: z.strictObject({ idPattern: z.string().min(1) }),
  tracker: z.strictObject({ kind: z.enum(["linear", "github", "local"]) }),
  worktree: z.strictObject({ bootstrap: z.array(z.string()) }),
  commands: z.strictObject({ selfCheck: z.array(z.string()) }),
  pr: z.strictObject({
    autoMerge: z.boolean(),
    mergeMethod: z.enum(["squash", "merge", "rebase"]),
    maxCiFixAttempts: z.int().min(0),
  }),
  models: z.strictObject({
    worker: modelChoice,
    reviewer: z.strictObject({ medium: modelChoice, high: modelChoice }),
    triage: z.string().min(1),
    escalation: z.record(z.string(), z.string().min(1)),
  }),
});

async function render(
  names: readonly string[],
  layout: (typeof layouts)[number],
  answers: Record<string, string> = {},
) {
  const built = await buildSelection(names, layout, { emet: answers }, { format: true });
  if (!built.ok) throw new Error(built.error.message);
  const read = (path: string) => String(built.plan.vfs.read(path));
  return { ...built, read, paths: built.plan.vfs.paths() };
}

describe.each(layouts)("emet (%s)", (layout) => {
  test.each(trackers)("seeds a valid config and agent docs for %s", async (tracker) => {
    const { read, lockfile, paths } = await render(["emet"], layout, {
      tracker,
      ticketPrefix: "SHOP",
      trunk: "develop",
    });
    const config = configSchema.parse(JSON.parse(read(configPath)));
    expect(config.tracker.kind).toBe(tracker);
    expect(config.repo.trunk).toBe("develop");
    const id = new RegExp(config.ticket.idPattern);
    expect(id.test("SHOP-12")).toBe(true);
    expect(id.test("12")).toBe(true);
    expect(id.test("#12")).toBe(true);
    expect(id.test("SHOP-x")).toBe(false);
    expect(read("docs/agents/issue-tracker.md")).toContain("`SHOP`");
    for (const path of agentDocs) expect(paths).toContain(path);
    for (const path of [configPath, ...agentDocs]) {
      expect(lockfile.files[path]).toMatchObject({ owners: ["emet"], mode: "seed" });
      expect(read(path)).not.toContain("{{");
    }
    const other = tracker === "linear" ? /github/i : /linear/i;
    for (const path of agentDocs) {
      expect(read(path)).not.toMatch(other);
      expect(read(path)).not.toMatch(/\bAO-|AndryOre|aokit|streamboss/);
    }
    expect(read("docs/agents/issue-tracker.md")).toContain(`Tracker: \`${tracker}\``);
  });

  test("ignores the run state and worktrees, and adds its Region", async () => {
    const { read } = await render(["emet"], layout);
    expect(read(".gitignore")).toContain(".emet/\n.claude/worktrees/\n");
    expect(read("AGENTS.md")).toContain("aokit:begin emet:agents");
  });

  test("links only to files the Project has", async () => {
    const { read, paths } = await render(["emet"], layout);
    for (const path of agentDocs) {
      for (const [, link = ""] of read(path).matchAll(/\]\(([^)#]+)[^)]*\)/g)) {
        expect(paths).toContain(posix.join(posix.dirname(path), link));
      }
    }
  });

  test("puts the agent docs in the docs index with adr-docs", async () => {
    const { read, paths } = await render(["emet", "adr-docs"], layout);
    const docs = Object.fromEntries(
      paths
        .filter((path) => path.startsWith("docs/") && path.endsWith(".md"))
        .map((path) => [path.slice("docs/".length), read(path)]),
    );
    const unreachable = findUnreachableDocs(docs);
    expect(unreachable).toEqual([]);
  });
});

test("builds without adr-docs and writes no docs index", async () => {
  const { paths } = await render(["emet"], "single");
  expect(paths).not.toContain("docs/README.md");
});

test("a Project without the agent Modules has none of their files", async () => {
  const { paths } = await render(["oxc", "adr-docs"], "single");
  const theirs = new Set([configPath, ...agentDocs, ".claude/settings.json"]);
  expect(paths.filter((path) => theirs.has(path))).toEqual([]);
  expect(paths.filter((path) => /^(\.agents|scripts\/agents|docs\/agents)\//.test(path))).toEqual(
    [],
  );
});

test("takes the tracker and the ticket prefix as Answers", () => {
  const modules = [parseManifest(emet)];
  expect(parseAnswers(["emet.tracker=github", "emet.ticketPrefix=WEB"], modules)).toEqual({
    emet: { tracker: "github", ticketPrefix: "WEB" },
  });
});

test.each(['A"B', "A\\d", "A(B"])(
  "keeps the config valid with the ticket prefix %s",
  async (prefix) => {
    const { read } = await render(["emet"], "single", { ticketPrefix: prefix });
    const config = configSchema.parse(JSON.parse(read(configPath)));
    expect(new RegExp(config.ticket.idPattern).test("APP-12")).toBe(true);
  },
);

/** Runs the seeded self-check in a directory holding only `package.json` with `scripts`. */
async function selfCheck(scripts: Record<string, string>): Promise<number[]> {
  const { read } = await render(["emet"], "single");
  const { commands } = configSchema.parse(JSON.parse(read(configPath)));
  const directory = await mkdtemp(join(tmpdir(), "aokit-emet-"));
  try {
    await writeFile(join(directory, "package.json"), JSON.stringify({ scripts }));
    return commands.selfCheck.map((command) => {
      const [, ...args] = command.split(" ");
      return Bun.spawnSync([process.execPath, ...args], { cwd: directory }).exitCode;
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("the self-check passes in a Project without scripts", async () => {
  const exitCodes = await selfCheck({});
  expect(exitCodes.length).toBeGreaterThan(0);
  expect(exitCodes.filter((code) => code !== 0)).toEqual([]);
});

test("the self-check fails when the composed `ci:local` fails", async () => {
  expect(await selfCheck({ "ci:local": "exit 1" })).toContain(1);
});
