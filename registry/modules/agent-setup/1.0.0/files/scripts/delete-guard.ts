import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Locations a single `rm` may delete inside. */
export interface RemovalRoots {
  readonly repoRoot: string;
  readonly tempDirectory: string;
  /** Directory the command runs in; relative targets resolve against it. Defaults to `repoRoot`. */
  readonly workingDirectory?: string;
}

/** Whether a removal runs without a prompt or needs a confirmation. */
export type RemovalDecision = "allow" | "ask";

/** The PreToolUse output that approves a command without a prompt. */
export const approvalOutput = JSON.stringify({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" },
});

const confirmationOutput = JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "ask",
    permissionDecisionReason:
      "Only a single rm of literal paths inside the project or the temp directory runs without a confirmation.",
  },
});

/** The project this script is installed in, as `scripts/agents/delete-guard.ts`. */
const scriptRoots: RemovalRoots = {
  repoRoot: resolve(import.meta.dir, "..", ".."),
  tempDirectory: tmpdir(),
};

const forbiddenCharacters = /[;&|<>`$(){}*?[\]!\\~#'"\n\r\t=]/;
const plainFlag = /^-[A-Za-z]+$/;
const removalWord = /(?:^|[^\w.-])rm(?:\s|$)/;

function isInside(root: string, candidate: string): boolean {
  const relation = relative(root, candidate);
  return (
    relation !== "" &&
    relation !== ".." &&
    !relation.startsWith(`..${sep}`) &&
    !isAbsolute(relation)
  );
}

/** Follows the links of the part of a path that exists. */
function followLinks(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(followLinks(parent), basename(path));
  }
}

/** Where `rm` deletes: it follows links in the parents, and in the target only with a final slash. */
function removedLocation(path: string, target: string): string {
  return target.endsWith("/")
    ? followLinks(path)
    : join(followLinks(dirname(path)), basename(path));
}

function isSafeTarget(target: string, roots: RemovalRoots): boolean {
  if (target.split("/").includes("..")) return false;
  const path = resolve(roots.workingDirectory ?? roots.repoRoot, target);
  const removed = removedLocation(path, target);
  const project = followLinks(roots.repoRoot);
  if (removed === project || isInside(removed, project)) return false;
  if (isInside(project, removed)) {
    return !relative(project, removed)
      .split(sep)
      .some((segment) => segment.toLowerCase() === ".git");
  }
  return isInside(followLinks(roots.tempDirectory), removed);
}

/**
 * Allows a shell command that is a single plain `rm` whose literal targets stay inside the project
 * or the system temp directory, and asks for anything else. It reduces mistakes and is not a
 * security boundary.
 */
export function decideRemoval(command: string, roots: RemovalRoots): RemovalDecision {
  if (forbiddenCharacters.test(command)) return "ask";
  const [program, ...rest] = command.trim().split(/ +/);
  if (program !== "rm") return "ask";
  const flags = rest.filter((token) => token.startsWith("-"));
  const targets = rest.filter((token) => !token.startsWith("-"));
  if (targets.length === 0 || !flags.every((flag) => plainFlag.test(flag))) return "ask";
  return targets.every((target) => isSafeTarget(target, roots)) ? "allow" : "ask";
}

function parsePayload(rawPayload: string): unknown {
  try {
    return JSON.parse(rawPayload);
  } catch {
    return undefined;
  }
}

/** Extracts the string `cwd` field from the PreToolUse payload, if present. */
export function readWorkingDirectory(rawPayload: string): string | undefined {
  const payload = parsePayload(rawPayload);
  if (typeof payload !== "object" || payload === null || !("cwd" in payload)) return undefined;
  return typeof payload.cwd === "string" ? payload.cwd : undefined;
}

/** Extracts `tool_input.command` from the PreToolUse payload, if it is a string. */
export function readCommand(rawPayload: string): string | undefined {
  const payload = parsePayload(rawPayload);
  if (typeof payload !== "object" || payload === null || !("tool_input" in payload)) {
    return undefined;
  }
  const toolInput = payload.tool_input;
  if (typeof toolInput !== "object" || toolInput === null || !("command" in toolInput)) {
    return undefined;
  }
  return typeof toolInput.command === "string" ? toolInput.command : undefined;
}

/** The hook output for a PreToolUse payload; empty when the command names no `rm`. */
export function respondToHook(rawPayload: string, roots: RemovalRoots): string {
  const command = readCommand(rawPayload);
  if (command === undefined || !removalWord.test(command)) return "";
  const workingDirectory = readWorkingDirectory(rawPayload) ?? roots.repoRoot;
  return decideRemoval(command, { ...roots, workingDirectory }) === "allow"
    ? approvalOutput
    : confirmationOutput;
}

if (import.meta.main) process.stdout.write(respondToHook(await Bun.stdin.text(), scriptRoots));
