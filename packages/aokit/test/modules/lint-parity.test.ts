import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { ModuleManifest } from "@aokit/module";
import { z } from "zod";

import { loadReference } from "../../../../tools/lint-parity/command.ts";
import {
  checkRuleCoverage,
  normalizeRuleId,
  type ResolvedRules,
} from "../../../../tools/lint-parity/coverage.ts";
import { resolveConfig } from "../../../../tools/lint-parity/resolve.ts";
import { loadSourceManifests } from "../matrix/source.ts";
import { buildSelection } from "./support/index.ts";

/** Every Module that owns a reference rule, on a web base that satisfies each one. */
const referenceSelection = [
  "next",
  "tailwind4",
  "base-ui",
  "shadcn",
  "oxc",
  "oxlint-strict",
  "oxlint-react",
  "oxlint-next",
  "shadcn-lint",
] as const;

const configNames = [".oxlintrc.json", ".oxlintrc.shadcn.json"] as const;

/** The `jsPlugins` Oxlint loads from the Project's own source, so no stand-in is needed. */
const localPlugin = "./oxlint-plugin.ts";

const ruleTableSchema = z.record(z.string(), z.unknown());

const configSchema = z.object({
  jsPlugins: z
    .array(z.union([z.string(), z.object({ name: z.string(), specifier: z.string() })]))
    .default([]),
  rules: ruleTableSchema.default({}),
  overrides: z
    .array(
      z.looseObject({ files: z.array(z.string()).optional(), rules: ruleTableSchema.optional() }),
    )
    .default([]),
});

type OxlintConfig = z.infer<typeof configSchema>;

/** The alias a jsPlugin entry registers its rules under. */
function pluginAlias(entry: OxlintConfig["jsPlugins"][number]): string {
  if (typeof entry !== "string") return entry.name;
  return entry.replace(/^@/, "").split("/")[0] ?? entry;
}

/**
 * A plugin that defines every rule the config names under `alias` and reports nothing. aokit
 * installs none of the real plugins, and resolving a config only needs the rule names.
 */
function pluginDouble(alias: string, config: OxlintConfig): string {
  const tables = [config.rules, ...config.overrides.map((override) => override.rules ?? {})];
  const names = tables
    .flatMap((table) => Object.keys(table))
    .filter((id) => id.startsWith(`${alias}/`))
    .map((id) => id.slice(alias.length + 1));
  return `const rule = { meta: { schema: false }, create: () => ({}) };
export default {
  meta: { name: ${JSON.stringify(alias)} },
  rules: Object.fromEntries(${JSON.stringify([...new Set(names)])}.map((name) => [name, rule])),
};
`;
}

/**
 * Whether an override only reaches `.astro` files, which the reference selection has none of. Its
 * options are for another web base and would shadow the ones the rules run with here.
 */
function isAstroOnly({ files = [] }: OxlintConfig["overrides"][number]): boolean {
  return files.length > 0 && files.every((glob) => glob.endsWith(".astro"));
}

/**
 * Rewrites a rendered config so this repo can resolve it: every installed or wrapped jsPlugin
 * points at a stand-in next to it, and `.astro` overrides are left out.
 */
async function makeResolvable(configPath: string): Promise<void> {
  const raw: unknown = await Bun.file(configPath).json();
  const config = configSchema.parse(raw);
  const jsPlugins = await Promise.all(
    config.jsPlugins.map(async (entry) => {
      if (entry === localPlugin) return entry;
      const name = pluginAlias(entry);
      const file = `double-${name}.mjs`;
      await writeFile(join(dirname(configPath), file), pluginDouble(name, config));
      return { name, specifier: `./${file}` };
    }),
  );
  const overrides = config.overrides.filter((override) => !isAstroOnly(override));
  await writeFile(
    configPath,
    JSON.stringify({ ...ruleTableSchema.parse(raw), jsPlugins, overrides }),
  );
}

/** Renders the reference selection and resolves both of its Oxlint configs into one rule set. */
async function resolveReferenceSelection(directory: string): Promise<ResolvedRules> {
  const built = await buildSelection(referenceSelection, "single");
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  const { vfs } = built.plan;
  await Promise.all(
    vfs.paths().map(async (path) => {
      const content = vfs.read(path);
      if (content === undefined) return;
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content);
    }),
  );
  const resolved = await Promise.all(
    configNames.map(async (name) => {
      await makeResolvable(join(directory, name));
      return resolveConfig(join(directory, name));
    }),
  );
  return {
    rules: Object.fromEntries(resolved.flatMap((config) => Object.entries(config.rules ?? {}))),
    overrides: resolved.flatMap((config) => config.overrides ?? []),
  };
}

/** What one Module contributes to the Oxlint rule tables. */
interface RuleSource {
  readonly module: string;
  readonly config: unknown;
}

const offSettings: ReadonlySet<unknown> = new Set(["off", "allow", 0]);

/**
 * The rules a config claims: every top-level entry, and the entries an override enables. An
 * override that only switches a rule off narrows another owner's rule and does not claim it.
 */
function claimedRules(config: unknown): Set<string> {
  const { rules, overrides } = configSchema.parse(config);
  const enabledByOverride = overrides.flatMap((override) =>
    Object.entries(override.rules ?? {}).filter(([, setting]) => {
      const severity: unknown = Array.isArray(setting) ? setting[0] : setting;
      return !offSettings.has(severity);
    }),
  );
  return new Set(
    [...Object.keys(rules), ...enabledByOverride.map(([rule]) => rule)].map((rule) =>
      normalizeRuleId(rule),
    ),
  );
}

/** One `rule: module, module` line for every rule that more than one Module claims. */
function sharedRules(sources: readonly RuleSource[]): string[] {
  const owners = new Map<string, Set<string>>();
  for (const { module, config } of sources) {
    for (const rule of claimedRules(config)) {
      owners.set(rule, (owners.get(rule) ?? new Set()).add(module));
    }
  }
  return [...owners]
    .filter(([, modules]) => modules.size > 1)
    .map(([rule, modules]) => `${rule}: ${[...modules].join(", ")}`);
}

/** The Oxlint config files a Module ships and the values it merges into the lint points. */
async function ruleSources(manifest: ModuleManifest): Promise<RuleSource[]> {
  const module = manifest.name;
  const root = join(import.meta.dir, "..", "..", "..", "..", "registry-src", module);
  const shipped = await Promise.all(
    manifest.files
      .filter((file) => configNames.some((name) => file.to === name))
      .map(async (file): Promise<unknown> => Bun.file(join(root, file.from)).json()),
  );
  const merged = manifest.ops.flatMap((op): unknown[] => {
    if (op.op !== "mergeJson" || !("extensionPoint" in op)) return [];
    if (op.extensionPoint === "lint.rules") return [{ rules: op.value }];
    if (op.extensionPoint === "lint.overrides") return [{ overrides: op.value }];
    return [];
  });
  return [...shipped, ...merged].map((config) => ({ module, config }));
}

describe("lint rule reference", () => {
  let directory = "";
  let resolved: ResolvedRules = {};

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "aokit-lint-parity-"));
    resolved = await resolveReferenceSelection(directory);
  }, 60_000);

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  test("the reference selection enables or accepts every reference rule", async () => {
    expect(checkRuleCoverage(await loadReference(), resolved)).toEqual([]);
  });

  test("a rule no Module enables fails with its id", async () => {
    const seeded = [...(await loadReference()), { rule: "seeded/missing-rule", owner: "oxc" }];
    expect(checkRuleCoverage(seeded, resolved)).toEqual([
      { rule: "seeded/missing-rule", kind: "missing", owner: "oxc" },
    ]);
  });
});

describe("lint rule contributors", () => {
  test("no rule is contributed by two Modules", async () => {
    const manifests = await loadSourceManifests();
    const sources = (await Promise.all(manifests.map((manifest) => ruleSources(manifest)))).flat();
    expect(new Set(sources.map((source) => source.module))).toEqual(
      new Set(["oxc", "oxlint-next", "oxlint-react", "oxlint-strict", "shadcn-lint"]),
    );
    expect(sharedRules(sources)).toEqual([]);
  });

  test("a rule with two contributors fails and names both", () => {
    expect(
      sharedRules([
        { module: "oxc", config: { rules: { "eslint/no-var": "error" } } },
        { module: "seeded", config: { overrides: [{ rules: { "no-var": ["error"] } }] } },
        { module: "narrowing", config: { overrides: [{ rules: { "no-var": "off" } }] } },
      ]),
    ).toEqual(["no-var: oxc, seeded"]);
  });
});
