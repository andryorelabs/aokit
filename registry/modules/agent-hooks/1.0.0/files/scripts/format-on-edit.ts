import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const formattable = /\.(?:[cm]?[jt]s|[jt]sx|json|jsonc|css|scss|less|html|md|mdx|yaml|yml|toml)$/;

/** The Project this script is installed in, as `scripts/agents/format-on-edit.ts`. */
const projectRoot = resolve(import.meta.dir, "..", "..");

function property(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
}

function isInside(root: string, candidate: string): boolean {
  const relation = relative(root, candidate);
  return relation !== ".." && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

/**
 * The file a PostToolUse payload edited, when it can be formatted: an existing file of a supported
 * type that stays inside the Project after following links.
 */
export function formatTarget(input: unknown, root: string): string | undefined {
  const path = property(property(input, "tool_input"), "file_path");
  if (typeof path !== "string" || !formattable.test(path)) return undefined;
  const file = resolve(root, path);
  if (!existsSync(file) || !statSync(file).isFile()) return undefined;
  return isInside(realpathSync(root), realpathSync(file)) ? file : undefined;
}

function parseInput(text: string): object | undefined {
  try {
    const input: unknown = JSON.parse(text);
    return typeof input === "object" && input !== null && !Array.isArray(input) ? input : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Formats the edited file with the Project's Oxfmt, when it has one. Returns the exit code; 1
 * reports a problem without blocking the agent.
 */
export function formatEdited(
  rawInput: string,
  root: string = projectRoot,
  output: { write(message: string): unknown } = process.stderr,
): number {
  const input = parseInput(rawInput);
  if (input === undefined) {
    output.write("format-on-edit: the hook input is not a JSON object\n");
    return 1;
  }
  const file = formatTarget(input, root);
  const formatter = Bun.which("oxfmt", { PATH: join(root, "node_modules", ".bin") });
  if (file === undefined || formatter === null) return 0;
  const { exitCode, stderr } = Bun.spawnSync([formatter, "--no-error-on-unmatched-pattern", file], {
    cwd: root,
    stdout: "ignore",
  });
  if (exitCode === 0) return 0;
  output.write(stderr.toString());
  return 1;
}

if (import.meta.main) process.exitCode = formatEdited(await Bun.stdin.text());
