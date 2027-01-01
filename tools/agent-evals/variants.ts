import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** What the agent gets: the generated Project, or the same one without its Regions or skills. */
export const variants = ["full", "no-regions", "no-skills"] as const;

/** One of {@link variants}. */
export type Variant = (typeof variants)[number];

const regionPattern = /<!-- aokit:begin (\S+) -->[\s\S]*?<!-- aokit:end \1 -->\n?/g;

const skillDirectories = [".claude/skills", ".agents/skills"];

/**
 * Turns a generated single-Layout Project into `variant`. `no-regions` removes the Regions of
 * `AGENTS.md`, `no-skills` removes the skill directories, and nothing else changes.
 */
export async function applyVariant(directory: string, variant: Variant): Promise<void> {
  if (variant === "no-skills") {
    await Promise.all(
      skillDirectories.map((path) => rm(join(directory, path), { recursive: true, force: true })),
    );
  }
  const agentsFile = join(directory, "AGENTS.md");
  if (variant !== "no-regions" || !existsSync(agentsFile)) return;
  const text = await readFile(agentsFile, "utf8");
  await writeFile(agentsFile, text.replaceAll(regionPattern, ""));
}
