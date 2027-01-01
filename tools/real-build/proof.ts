import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join, posix } from "node:path";

import type { RunningProcess } from "./processes.ts";

/** Names of the Project's files, `node_modules`, `.git` and `.next` excluded. */
export async function listProjectFiles(root: string, relative = ""): Promise<string[]> {
  const entries = await readdir(join(root, relative), { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => !["node_modules", ".git", ".next"].includes(entry.name))
      .map(async (entry) => {
        const path = relative === "" ? entry.name : posix.join(relative, entry.name);
        if (entry.isDirectory()) return listProjectFiles(root, path);
        return entry.isFile() ? [path] : [];
      }),
  );
  return nested.flat();
}

const docsPointer = /`([^`\s]*node_modules\/[^`\s]*)`/gu;

/**
 * The docs paths the root `AGENTS.md` names that do not exist: each is looked up where its Target
 * installs it, then where the root hoists it.
 */
export async function missingDocsPointers(root: string): Promise<string[]> {
  const agents = await readFile(join(root, "AGENTS.md"), "utf8");
  const pointers = [...agents.matchAll(docsPointer)].map((match) => match[1] ?? "");
  return pointers.filter(
    (pointer) =>
      !existsSync(join(root, pointer)) &&
      !existsSync(join(root, pointer.slice(pointer.indexOf("node_modules/")))),
  );
}

/** The content of every agent file of the Project, keyed by path. */
export async function readAgentFiles(root: string): Promise<Map<string, string>> {
  const paths = (await listProjectFiles(root)).filter((path) =>
    ["AGENTS.md", "CLAUDE.md"].includes(posix.basename(path)),
  );
  const contents = await Promise.all(paths.map((path) => readFile(join(root, path), "utf8")));
  return new Map(paths.toSorted().map((path) => [path, contents[paths.indexOf(path)] ?? ""]));
}

function lineDiff(path: string, before: string | undefined, after: string | undefined): string {
  const old = before?.split("\n") ?? [];
  const next = after?.split("\n") ?? [];
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < old.length - start &&
    end < next.length - start &&
    old.at(-1 - end) === next.at(-1 - end)
  ) {
    end += 1;
  }
  return [
    `--- ${before === undefined ? "/dev/null" : path}`,
    `+++ ${after === undefined ? "/dev/null" : path}`,
    ...old.slice(start, old.length - end).map((line) => `-${line}`),
    ...next.slice(start, next.length - end).map((line) => `+${line}`),
  ].join("\n");
}

/** A diff of every agent file that was changed, added or removed; empty when none was. */
export function diffAgentFiles(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): string {
  return [...new Set([...before.keys(), ...after.keys()])]
    .toSorted()
    .filter((path) => before.get(path) !== after.get(path))
    .map((path) => lineDiff(path, before.get(path), after.get(path)))
    .join("\n");
}

/** A port nothing listens on at the time of the call. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (typeof address === "object" && address !== null) resolve(address.port);
        else reject(new Error("no free port"));
      });
    });
  });
}

const readyLine = /Ready in/u;

/** Resolves when the dev server reports it is ready; throws if it exits or takes too long. */
export async function waitUntilReady(server: RunningProcess, timeoutMs: number): Promise<void> {
  let exitCode: number | undefined;
  const watch = async (): Promise<void> => {
    exitCode = await server.exited;
  };
  void watch();
  const deadline = Date.now() + timeoutMs;
  while (!readyLine.test(server.output())) {
    if (exitCode !== undefined) {
      throw new Error(`the dev server exited with code ${exitCode} before it was ready`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`the dev server was not ready after ${timeoutMs} ms`);
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- polling
    await Bun.sleep(50);
  }
}
