import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";

/** A test layer that runs in its own CI job. */
export type Layer = "integration" | "browser" | "e2e" | "drift";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Which layers the Project has: a layer exists when the root `package.json` has its script. */
export function planLayers(scripts: Readonly<Record<string, unknown>>): Record<Layer, boolean> {
  return {
    integration: Object.hasOwn(scripts, "test:integration"),
    browser: Object.hasOwn(scripts, "test:browser"),
    e2e: Object.hasOwn(scripts, "test:e2e"),
    drift: Object.hasOwn(scripts, "db:drift"),
  };
}

/**
 * The outputs of the `plan` job for the content of the root `package.json`, one `name=value` line
 * each: every layer, and `database` when the Project can start its own with `db:up`.
 */
export function planOutputs(packageJson: string): string {
  const manifest: unknown = JSON.parse(packageJson);
  if (!isRecord(manifest)) throw new Error("package.json is not an object");
  const scripts = manifest.scripts ?? {};
  if (!isRecord(scripts)) throw new Error("package.json has scripts that are not an object");
  const outputs = { ...planLayers(scripts), database: Object.hasOwn(scripts, "db:up") };
  return Object.entries(outputs)
    .map(([name, value]) => `${name}=${String(value)}\n`)
    .join("");
}

/**
 * Writes the outputs for the Project in `directory` to `outputFile`, the GitHub step output, and
 * to the log.
 */
export async function writePlan(
  directory: string,
  outputFile: string | undefined,
  log: { write(message: string): unknown },
): Promise<void> {
  const outputs = planOutputs(await readFile(join(directory, "package.json"), "utf8"));
  log.write(outputs);
  if (outputFile !== undefined) await appendFile(outputFile, outputs);
}

if (import.meta.main) await writePlan(".", process.env.GITHUB_OUTPUT, process.stdout);
