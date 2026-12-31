import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

const docsFolder = "docs";
const indexName = "README.md";

const markdownName = /\.mdx?$/;
const quoteMarkers = /^(?: {0,3}> ?)+/;
const fenceLine = /^\s*(`{3,}|~{3,})(.*)$/;
const indentedLine = /^(?: {4}|\t)/;
const listItem = /^\s*(?:[-*+]|\d+[.)])\s/;
const codeSpan = /(?<!`)(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?(?<!`)\1(?!`)/g;
const comment = /<!--[\s\S]*?-->/g;
const inlineLink = /\]\(\s*(<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))+)/g;
const referenceLink = /^ {0,3}\[[^\]\n]+\]:\s*(<[^<>\n]*>|\S+)/gm;
const externalTarget = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** True when `line` closes the block that `fence` opened. */
function closesFence(line: string, fence: string): boolean {
  const [, marker = "", rest = ""] = fenceLine.exec(line) ?? [];
  return marker.startsWith(fence) && rest.trim() === "";
}

/**
 * Drops fenced and indented code blocks. An indented line is code only after a blank line outside
 * a list, where it would otherwise continue a paragraph or a list item.
 */
function withoutCodeBlocks(markdown: string): string {
  const kept: string[] = [];
  let fence: string | undefined;
  let inList = false;
  let inIndentedCode = false;
  let afterBlank = true;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.replace(quoteMarkers, "");
    if (fence !== undefined) {
      if (closesFence(line, fence)) fence = undefined;
      continue;
    }
    const blank = line.trim() === "";
    const indented = indentedLine.test(line);
    fence = fenceLine.exec(line)?.[1];
    inIndentedCode = indented && !inList && (inIndentedCode || afterBlank);
    if (listItem.test(line)) inList = true;
    else if (!blank && !indented && afterBlank) inList = false;
    afterBlank = blank;
    if (fence === undefined && !inIndentedCode) kept.push(line);
  }
  return kept.join("\n");
}

function linkTargets(markdown: string): string[] {
  const text = withoutCodeBlocks(markdown).replaceAll(codeSpan, "").replaceAll(comment, " ");
  return [inlineLink, referenceLink].flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match) => (match[1] ?? "").replaceAll(/^<|>$/g, "")),
  );
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * The path inside `docs/` that a link in `from` names, or `undefined` for a link that leaves it.
 */
function docsPath(from: string, target: string): string | undefined {
  if (externalTarget.test(target)) return undefined;
  const path = decoded(target.split(/[?#]/)[0] ?? "");
  if (path === "") return undefined;
  const resolved = path.startsWith("/")
    ? posix.normalize(path.slice(1))
    : posix.join(docsFolder, posix.dirname(from), path);
  if (!resolved.startsWith(`${docsFolder}/`)) return undefined;
  return resolved.slice(docsFolder.length + 1).replace(/\/$/, "");
}

/**
 * The Markdown files that no chain of relative links from `README.md` reaches, sorted. `files`
 * holds the content of each file by its path inside `docs/`.
 */
export function findUnreachableDocs(files: Readonly<Record<string, string>>): string[] {
  const contents = new Map(Object.entries(files));
  const reached = new Set(contents.has(indexName) ? [indexName] : []);
  for (const from of reached) {
    for (const target of linkTargets(contents.get(from) ?? "")) {
      const path = docsPath(from, target);
      if (path === undefined) continue;
      const file = contents.has(path) ? path : posix.join(path, indexName);
      if (contents.has(file)) reached.add(file);
    }
  }
  return [...contents.keys()].filter((file) => !reached.has(file)).toSorted();
}

/** Reads the Markdown files under `directory`, keyed by their path inside it. */
function readDocs(directory: string): Record<string, string> {
  if (!existsSync(directory)) return {};
  return Object.fromEntries(
    readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((name) => markdownName.test(name))
      .map((name) => [name.replaceAll("\\", "/"), readFileSync(join(directory, name), "utf8")]),
  );
}

/** Writes each problem as a line; returns the exit code. */
export function reportUnreachableDocs(
  directory: string,
  output: { write(message: string): unknown },
): number {
  const files = readDocs(join(directory, docsFolder));
  const index = `${docsFolder}/${indexName}`;
  const problems = Object.hasOwn(files, indexName)
    ? findUnreachableDocs(files).map(
        (file) => `${docsFolder}/${file} is not reachable from ${index}`,
      )
    : [`${index} is missing`];
  for (const problem of problems) output.write(`lint:docs-index: ${problem}\n`);
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = reportUnreachableDocs(process.cwd(), process.stderr);
