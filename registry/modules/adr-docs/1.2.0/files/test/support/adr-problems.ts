import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One broken ADR rule, on a file name inside `docs/adr/`.
 */
export interface AdrProblem {
  readonly file: string;
  readonly message: string;
}

const indexName = "README.md";
const templateName = "0000-template.md";
const namePattern = /^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const statusPattern = /^Status: \S/;
const datePattern = /^Date: \d{4}-\d{2}-\d{2}$/;
const revisedPattern = /^Revised: \d{4}-\d{2}-\d{2}(?: — |, )\S/;
const indexLinkPattern = /\]\((?:\.\/)?([^)/#]+\.md)\)/g;

function headerProblems(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const end = lines.findIndex((line) => line.startsWith("## "));
  const header = end === -1 ? lines : lines.slice(0, end);
  const problems: string[] = [];
  if (!header.some((line) => statusPattern.test(line))) problems.push('has no "Status:" line');
  if (!header.some((line) => datePattern.test(line))) {
    problems.push('has no "Date: YYYY-MM-DD" line');
  }
  if (header.some((line) => line.startsWith("Revised") && !revisedPattern.test(line))) {
    problems.push('has a "Revised:" line that is not "Revised: YYYY-MM-DD — reason"');
  }
  return problems;
}

function indexedFiles(index: string): Set<string> {
  const rows = index.split(/\r?\n/).filter((line) => line.startsWith("|"));
  return new Set(
    rows.flatMap((row) =>
      [...row.matchAll(indexLinkPattern)].flatMap((match) => match.slice(1, 2)),
    ),
  );
}

/**
 * Checks the Markdown files of `docs/adr/`, keyed by file name. The template is exempt from the
 * header and index rules.
 */
export function findAdrProblems(files: Readonly<Record<string, string>>): AdrProblem[] {
  const index = new Map(Object.entries(files)).get(indexName);
  if (index === undefined) return [{ file: indexName, message: "is missing" }];
  const indexed = indexedFiles(index);
  const records = Object.entries(files)
    .filter(([file]) => file !== indexName && file !== templateName)
    .toSorted(([left], [right]) => left.localeCompare(right));
  const problems = records.flatMap(([file, content]) => {
    const messages = namePattern.test(file) ? [] : ["is not named NNNN-kebab-title.md"];
    messages.push(...headerProblems(content));
    if (!indexed.has(file)) messages.push("has no row in the README.md index");
    return messages.map((message) => ({ file, message }));
  });
  const orphans = [...indexed]
    .filter((file) => !Object.hasOwn(files, file))
    .map((file) => ({ file, message: "has a row in the README.md index but no file" }));
  return [...problems, ...orphans];
}

/**
 * Reads the Markdown files of an ADR directory, keyed by file name.
 */
export function readAdrFiles(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory)
      .filter((name) => name.endsWith(".md"))
      .map((name) => [name, readFileSync(join(directory, name), "utf8")]),
  );
}
