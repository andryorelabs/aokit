import { existsSync } from "node:fs";
import { resolve } from "node:path";

const agentsImport = "@AGENTS.md";
const claudePath = "CLAUDE.md";
const settingsPath = ".claude/settings.json";

const regionMarker = /^<!-- aokit:(?:begin|end) \S+ -->$/;
const commandSeparator = /&&|\|\||[;|\n]/;
const shellWord = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;
const projectVariable = /^\$(?:CLAUDE_PROJECT_DIR|\{CLAUDE_PROJECT_DIR\})\//;
const scriptExtension = /\.(?:[cm]?[jt]s|sh|bash|py|rb)$/;
const unresolvable = /[$~*?<>()`]/;

/** Why `CLAUDE.md` is not just the import of `AGENTS.md`; aokit's markers do not count. */
export function claudeFileProblems(text: string | undefined): string[] {
  const lines = (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !regionMarker.test(line));
  return lines.length === 1 && lines[0] === agentsImport
    ? []
    : [
        `${claudePath} must contain only \`${agentsImport}\`; move everything else to AGENTS.md or a skill`,
      ];
}

/** The path a word names, when it is a script; a program run from the project needs no extension. */
function scriptPath(word: string, isProgram: boolean): string[] {
  const path = word.replace(projectVariable, "");
  if (unresolvable.test(path)) return [];
  return scriptExtension.test(path) || (isProgram && path !== word) ? [path] : [];
}

/** The script files a shell command of a hook runs, relative to the project unless absolute. */
export function hookScripts(command: string): string[] {
  return command
    .split(commandSeparator)
    .flatMap((part) =>
      (part.match(shellWord) ?? []).flatMap((word, index) =>
        scriptPath(word.replaceAll(/["']/g, ""), index === 0),
      ),
    );
}

function property(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
}

function list(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The scripts of one hook, in the shell form or the `command` plus `args` form. */
function scriptsOf(hook: unknown): string[] {
  const command = property(hook, "command");
  if (typeof command !== "string") return [];
  const words = property(hook, "args");
  if (!Array.isArray(words)) return hookScripts(command);
  return [command, ...list(words)].flatMap((word, index) =>
    typeof word === "string" ? scriptPath(word, index === 0) : [],
  );
}

/** Reports settings that cannot be read and hooks whose script file is missing. */
export function settingsProblems(
  text: string | undefined,
  exists: (path: string) => boolean,
): string[] {
  let settings: unknown;
  try {
    settings = JSON.parse(text ?? "{}");
  } catch {
    return [`${settingsPath} is not valid JSON`];
  }
  return Object.entries(property(settings, "hooks") ?? {}).flatMap(([event, groups]) =>
    list(groups)
      .flatMap((group) => list(property(group, "hooks")))
      .flatMap((hook) => scriptsOf(hook))
      .filter((script) => !exists(script))
      .map(
        (script) => `${settingsPath} registers a ${event} hook whose script ${script} is missing`,
      ),
  );
}

async function readOptional(path: string): Promise<string | undefined> {
  const file = Bun.file(path);
  return (await file.exists()) ? file.text() : undefined;
}

/** Every problem in the agent files of a project directory. */
export async function lintAgents(directory: string): Promise<string[]> {
  const [claude, settings] = await Promise.all(
    [claudePath, settingsPath].map((path) => readOptional(resolve(directory, path))),
  );
  return [
    ...claudeFileProblems(claude),
    ...settingsProblems(settings, (path) => existsSync(resolve(directory, path))),
  ];
}

/** Writes each problem as a line; returns the exit code. */
export async function reportProblems(
  directory: string,
  output: { write(message: string): unknown },
): Promise<number> {
  const problems = await lintAgents(directory);
  for (const problem of problems) output.write(`lint:agents: ${problem}\n`);
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = await reportProblems(process.cwd(), process.stderr);
