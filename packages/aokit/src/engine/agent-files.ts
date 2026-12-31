import { aokitCommandLines } from "../mcp/guidance/static.ts";
import { upsertRegion } from "../patchers/markdown/regions.ts";
import { type LayoutName, layoutTables, type Target } from "./layout.ts";
import type { OpVfs } from "./ops.ts";

/** The reserved pseudo-owner of the Agent files' header and `CLAUDE.md` Regions. */
export const coreOwner = "aokit";

const agentsPath = "AGENTS.md";
const claudePath = "CLAUDE.md";
const headerRegionId = `${coreOwner}:header`;
const claudeRegionId = `${coreOwner}:claude`;

/** The Targets listed in the `aokit:header` Target table: the six core Targets. */
export const headerTargets: readonly Target[] = [
  "root",
  "config",
  "web",
  "server",
  "db",
  "shared-ui",
];

function targetTable(layout: LayoutName): string {
  const rows = headerTargets.map((target) => {
    const directory = layoutTables[layout][target];
    return [`\`${target}\``, `\`${directory === "" ? "." : directory}\``] as const;
  });
  const header = ["Target", "Path"] as const;
  const widths = [0, 1].map((column) =>
    Math.max(header[column]?.length ?? 0, ...rows.map((row) => row[column]?.length ?? 0)),
  );
  const line = (cells: readonly string[]): string =>
    `| ${cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join(" | ")} |`;
  const divider = `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`;
  return [line(header), divider, ...rows.map((row) => line(row))].join("\n");
}

function commandList(): string {
  return aokitCommandLines
    .map(([command, description]) => `- \`${command}\`: ${description}`)
    .join("\n");
}

type RootScripts = Readonly<Record<string, string>>;

const finishScripts = ["check", "test"] as const;

function finishSection(scripts: RootScripts): string[] {
  const commands = finishScripts
    .filter((name) => scripts[name] !== undefined)
    .map((name) => `\`bun run ${name}\``);
  return commands.length === 0
    ? []
    : ["## Before you finish", "", `Run ${commands.join(" and ")}, and fix every failure.`, ""];
}

function layoutSection(layout: LayoutName): string[] {
  const summary = `This Project uses the \`${layout}\` Layout.`;
  return layout === "monorepo"
    ? ["## Layout", "", `${summary} Each Target resolves to this path:`, "", targetTable(layout)]
    : ["## Layout", "", summary];
}

/**
 * The body of the `aokit:header` Region for a Layout and the root `package.json` scripts, authored
 * in Oxfmt style.
 */
export function renderHeader(layout: LayoutName, scripts: RootScripts = {}): string {
  return [
    "",
    "# Agent guide",
    "",
    ...finishSection(scripts),
    "This Project was generated and is kept up to date by aokit. Extend it with aokit instead of editing generated files by hand.",
    "",
    ...layoutSection(layout),
    "",
    "## Commands",
    "",
    commandList(),
    "",
    "Do not edit inside aokit markers (`<!-- aokit:begin ... -->` to `<!-- aokit:end ... -->`): aokit rewrites those Regions. Write your own notes outside them.",
  ].join("\n");
}

/**
 * Writes the Agent files every Render contains: `AGENTS.md` with the `aokit:header` Region on
 * top and `CLAUDE.md` with the `aokit:claude` Region that imports `AGENTS.md`.
 */
export function writeAgentFiles(vfs: OpVfs, layout: LayoutName, scripts: RootScripts = {}): void {
  const agents = upsertRegion(
    String(vfs.read(agentsPath) ?? ""),
    { id: headerRegionId, content: renderHeader(layout, scripts) },
    "top",
  );
  vfs.write(agentsPath, agents, { ownership: "managed" });
  const claude = upsertRegion(
    String(vfs.read(claudePath) ?? ""),
    { id: claudeRegionId, content: "\n@AGENTS.md" },
    "top",
  );
  vfs.write(claudePath, claude, { ownership: "managed" });
}
