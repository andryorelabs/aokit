import { realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { failureEnvelope, type Envelope } from "../cli/envelope.ts";

/** Whether a filesystem call failed because the path, or one of its parents, is not there. */
export function isMissingPath(thrown: unknown): boolean {
  return (
    thrown instanceof Error &&
    "code" in thrown &&
    (thrown.code === "ENOENT" || thrown.code === "ENOTDIR")
  );
}

/**
 * Resolves `..` segments and every symlink of the deepest existing ancestor, so a plan and its
 * apply name the same directory on disk even when a link moves in between.
 */
async function canonicalDirectory(directory: string): Promise<string> {
  const normalized = resolve(directory);
  try {
    return await realpath(normalized);
  } catch (thrown) {
    if (!isMissingPath(thrown)) throw thrown;
    const parent = dirname(normalized);
    if (parent === normalized) return normalized;
    return join(await canonicalDirectory(parent), basename(normalized));
  }
}

function directoryOf(input: unknown): string {
  return input !== null &&
    typeof input === "object" &&
    "directory" in input &&
    typeof input.directory === "string"
    ? input.directory
    : "";
}

/**
 * The canonical form of the `directory` field of a tool input, or the `INVALID_INPUT` envelope
 * every tool answers with when that field is not an absolute path.
 */
export async function resolveProjectDirectory(
  input: unknown,
): Promise<
  | { readonly ok: true; readonly directory: string }
  | { readonly ok: false; readonly envelope: Envelope }
> {
  const requested = directoryOf(input);
  if (!isAbsolute(requested)) {
    return {
      ok: false,
      envelope: failureEnvelope({
        code: "INVALID_INPUT",
        message: `\`directory\` must be an absolute path; got \`${requested}\``,
        fix: "pass an absolute path in `directory`, for example `/home/me/projects/my-app`; the server's working directory is not known to the agent",
      }),
    };
  }
  return { ok: true, directory: await canonicalDirectory(requested) };
}
