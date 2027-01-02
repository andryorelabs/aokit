import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { isRecord, normalizeRuleId, toList, type ResolvedRules } from "./coverage";

const oxlintBinary = resolve(import.meta.dir, "../../node_modules/.bin/oxlint");

const nativePlugins: ReadonlySet<string> = new Set([
  "typescript",
  "unicorn",
  "react",
  "react-perf",
  "jsx-a11y",
  "nextjs",
  "import",
  "jsdoc",
  "promise",
  "node",
  "jest",
  "vitest",
  "oxc",
  "vue",
]);

function isJsPluginRule(rule: string): boolean {
  const normalized = normalizeRuleId(rule);
  const separator = normalized.lastIndexOf("/");
  return separator !== -1 && !nativePlugins.has(normalized.slice(0, separator));
}

/** The top-level rule table of a parsed config, empty when it has none. */
function ruleTable(config: unknown): Record<string, unknown> {
  return isRecord(config) && isRecord(config.rules) ? config.rules : {};
}

/** The top-level jsPlugin rules of a config file, in the `--print-config` setting shape. */
async function readJsPluginRules(configPath: string): Promise<Record<string, unknown>> {
  const module: unknown = await import(pathToFileURL(configPath).href);
  return Object.fromEntries(
    Object.entries(ruleTable(isRecord(module) ? module.default : undefined))
      .filter(([rule]) => isJsPluginRule(rule))
      .map(([rule, setting]) => {
        const [severity, ...options] = toList(setting);
        return [rule, [severity, options]];
      }),
  );
}

/**
 * Resolves an Oxlint config with `--print-config`. That output leaves out
 * top-level jsPlugin rules, so they are read from the config file itself;
 * those reached only through `extends` are not seen.
 */
export async function resolveConfig(configPath: string): Promise<ResolvedRules> {
  const printed = Bun.spawnSync([oxlintBinary, "-c", configPath, "--print-config"]);
  if (printed.exitCode !== 0) {
    const detail = `${printed.stdout.toString()}${printed.stderr.toString()}`.trim();
    throw new Error(`oxlint could not resolve ${configPath}: ${detail}`);
  }
  const resolved: unknown = JSON.parse(printed.stdout.toString());
  const overrides = isRecord(resolved) ? resolved.overrides : undefined;
  return {
    rules: { ...ruleTable(resolved), ...(await readJsPluginRules(configPath)) },
    overrides: Array.isArray(overrides)
      ? overrides.map((override: unknown) => ({ rules: ruleTable(override) }))
      : [],
  };
}
