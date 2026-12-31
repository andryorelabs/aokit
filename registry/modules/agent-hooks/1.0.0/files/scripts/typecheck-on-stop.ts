import { resolve } from "node:path";

const typeScriptFile = /\.(?:[cm]?ts|tsx)$/;
const maximumLines = 40;

/** The Project this script is installed in, as `scripts/agents/typecheck-on-stop.ts`. */
const projectRoot = resolve(import.meta.dir, "..", "..");

/** Whether a Stop hook runs the typecheck or lets the agent stop. */
export type StopDecision = "typecheck" | "skip";

/**
 * Skips on the second pass, so the hook cannot loop, and when no TypeScript file changed.
 * `changedFiles` is undefined when Git cannot tell, which runs the typecheck.
 */
export function decideStop(
  input: unknown,
  changedFiles: readonly string[] | undefined,
): StopDecision {
  const isSecondPass =
    typeof input === "object" &&
    input !== null &&
    "stop_hook_active" in input &&
    input.stop_hook_active === true;
  if (isSecondPass) return "skip";
  return changedFiles?.some((file) => typeScriptFile.test(file)) === false ? "skip" : "typecheck";
}

/** The message for a failed script, at most 40 lines long. */
export function reportTypecheck(script: string, output: string): string {
  const header = `\`bun run ${script}\` failed:`;
  const lines = output.trimEnd().split("\n");
  const room = maximumLines - 1;
  const shown =
    lines.length <= room
      ? lines
      : [...lines.slice(0, room - 1), `(${lines.length - room + 1} more lines)`];
  return `${[header, ...shown].join("\n")}\n`;
}

/**
 * The paths Git reports as changed or untracked in the Project, or undefined outside a
 * repository. A rename lists both its new and its old path.
 */
function readChangedFiles(root: string): string[] | undefined {
  const { exitCode, stdout } = Bun.spawnSync(
    ["git", "status", "--porcelain", "-z", "--untracked-files=all", "--", "."],
    { cwd: root, stderr: "ignore" },
  );
  return exitCode === 0 ? stdout.toString().split("\0").filter(Boolean) : undefined;
}

/** The `typecheck` and `*:typecheck` scripts of the root `package.json`. */
async function typecheckScripts(root: string): Promise<string[]> {
  const file = Bun.file(resolve(root, "package.json"));
  if (!(await file.exists())) return [];
  const manifest: unknown = await file.json();
  const scripts =
    typeof manifest === "object" && manifest !== null && "scripts" in manifest
      ? manifest.scripts
      : undefined;
  return Object.keys(scripts ?? {}).filter(
    (name) => name === "typecheck" || name.endsWith(":typecheck"),
  );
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
 * Runs the typecheck scripts when the agent stops. Returns the exit code: 2 sends the agent back
 * to work with the output, 1 reports a problem without blocking.
 */
export async function checkOnStop(
  rawInput: string,
  root: string = projectRoot,
  output: { write(message: string): unknown } = process.stderr,
): Promise<number> {
  const input = parseInput(rawInput);
  if (input === undefined) {
    output.write("typecheck-on-stop: the hook input is not a JSON object\n");
    return 1;
  }
  if (decideStop(input, readChangedFiles(root)) === "skip") return 0;
  for (const script of await typecheckScripts(root)) {
    const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, "run", script], {
      cwd: root,
    });
    if (exitCode !== 0) {
      output.write(reportTypecheck(script, `${stdout.toString()}${stderr.toString()}`));
      return 2;
    }
  }
  return 0;
}

if (import.meta.main) process.exitCode = await checkOnStop(await Bun.stdin.text());
