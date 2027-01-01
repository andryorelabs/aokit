import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** A quarantine tag, or why it is not a valid one. */
export type QuarantineTag =
  | { readonly ok: true; readonly ticket: string; readonly expires: string }
  | { readonly ok: false; readonly problem: string };

/** A bad or expired quarantine tag, and the title of the test or suite that carries it. */
export interface QuarantineProblem {
  readonly title: string;
  readonly message: string;
}

const format = "expected @quarantine:<ticket>:<YYYY-MM-DD>";
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;

function isRealDate(date: string): boolean {
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
}

/** Reads a `@quarantine:<ticket>:<YYYY-MM-DD>` tag; expiry is not checked here. */
export function parseQuarantineTag(tag: string): QuarantineTag {
  const [marker, ticket = "", date = "", ...rest] = tag.split(":");
  if (marker !== "@quarantine") return { ok: false, problem: `is misspelled; ${format}` };
  if (ticket === "" || datePattern.test(ticket)) {
    return { ok: false, problem: `has no ticket; ${format}` };
  }
  if (rest.length > 0 || !datePattern.test(date)) {
    return { ok: false, problem: `has an invalid date; ${format}` };
  }
  if (!isRealDate(date)) return { ok: false, problem: `has an impossible date; ${format}` };
  return { ok: true, ticket, expires: date };
}

const tokenPattern =
  /(?<comment>\/\/.*|\/\*[\s\S]*?\*\/)|(?<text>"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|(?<word>[\w$]+)|(?<punct>\S)/gu;
const regexLiteralPattern = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/uy;

interface Token {
  readonly kind: "text" | "word" | "punct";
  readonly value: string;
}

/** Whether a `/` after `previous` starts a regular expression instead of dividing. */
function startsRegex(previous: Token | undefined): boolean {
  if (previous === undefined) return true;
  if (previous.kind === "word") return previous.value === "return";
  return previous.kind === "punct" && !")]}".includes(previous.value);
}

/** Splits source into strings, words and punctuation, skipping comments and regex literals. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const pattern = new RegExp(tokenPattern);
  for (let match = pattern.exec(source); match !== null; match = pattern.exec(source)) {
    const { text, word, punct } = match.groups ?? {};
    if (text !== undefined) tokens.push({ kind: "text", value: text.slice(1, -1) });
    if (word !== undefined) tokens.push({ kind: "word", value: word });
    if (punct === undefined) continue;
    if (punct === "/" && startsRegex(tokens.at(-1))) {
      regexLiteralPattern.lastIndex = match.index;
      if (regexLiteralPattern.test(source)) pattern.lastIndex = regexLiteralPattern.lastIndex;
    }
    tokens.push({ kind: "punct", value: punct });
  }
  return tokens;
}

/** An open bracket; a call with a string first argument has that string as its title. */
interface Frame {
  readonly bracket: string;
  readonly title?: string;
  readonly isTest: boolean;
  readonly isTagList: boolean;
}

const testCallees = /^(?:test|it|describe)$|Test$/u;

/** The first name of the `a.b.c` chain that ends right before `index`. */
function calleeRoot(tokens: readonly Token[], index: number): string {
  let start = index - 1;
  while (tokens[start - 1]?.value === ".") start -= 2;
  return tokens[start]?.value ?? "";
}

function followsTagKey(tokens: readonly Token[], index: number): boolean {
  return tokens[index - 1]?.value === ":" && tokens[index - 2]?.value === "tag";
}

function openFrame(tokens: readonly Token[], index: number): Frame {
  const bracket = tokens[index]?.value ?? "";
  const first = tokens[index + 1];
  const isCall = bracket === "(" && first?.kind === "text";
  return {
    bracket,
    isTest: isCall && testCallees.test(calleeRoot(tokens, index)),
    isTagList: bracket === "[" && followsTagKey(tokens, index),
    ...(isCall ? { title: first.value } : {}),
  };
}

/** The title that owns the string at `index`, when that string can carry tags. */
function taggedTitle(
  tokens: readonly Token[],
  index: number,
  frames: readonly Frame[],
): string | undefined {
  const top = frames.at(-1);
  if (top?.isTest === true && tokens[index - 1]?.value === "(") return top.title;
  if (!followsTagKey(tokens, index) && top?.isTagList !== true) return undefined;
  return frames.findLast((frame) => frame.title !== undefined)?.title ?? "(unknown test)";
}

function problemWith(tag: string, today: string): string | undefined {
  const parsed = parseQuarantineTag(tag);
  if (!parsed.ok) return `${tag} ${parsed.problem}`;
  return parsed.expires < today ? `${tag} expired on ${parsed.expires}` : undefined;
}

/**
 * The invalid and expired quarantine tags in a spec file, read from test titles and `tag` values.
 * A tag is good through its expiry date, in UTC.
 */
export function findQuarantineProblems(source: string, today: Date): QuarantineProblem[] {
  const tokens = tokenize(source);
  const date = today.toISOString().slice(0, 10);
  const frames: Frame[] = [];
  const problems: QuarantineProblem[] = [];
  for (const [index, { kind, value }] of tokens.entries()) {
    if (kind === "punct" && "([{".includes(value)) frames.push(openFrame(tokens, index));
    if (kind === "punct" && ")]}".includes(value)) frames.pop();
    if (kind !== "text") continue;
    const title = taggedTitle(tokens, index, frames);
    if (title === undefined) continue;
    for (const [tag] of value.matchAll(/@quarantine\S*/giu)) {
      const message = problemWith(tag, date);
      if (message !== undefined) problems.push({ title, message });
    }
  }
  return problems;
}

/** Checks every spec under `e2e/` in `directory` and returns the exit code. */
export async function lintQuarantine(
  directory: string,
  today: Date,
  errorOutput: { write(message: string): unknown },
): Promise<number> {
  const files = await Array.fromAsync(new Bun.Glob("e2e/**/*.e2e.ts").scan({ cwd: directory }));
  const reports = await Promise.all(
    files.toSorted().map(async (file) => {
      const source = await readFile(join(directory, file), "utf8");
      return findQuarantineProblems(source, today).map(
        ({ title, message }) => `${file}: "${title}": ${message}\n`,
      );
    }),
  );
  const lines = reports.flat();
  for (const line of lines) errorOutput.write(line);
  return lines.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = await lintQuarantine(".", new Date(), process.stderr);
