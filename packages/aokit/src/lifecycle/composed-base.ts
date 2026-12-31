import { applyEdits, modify } from "jsonc-parser";

import { coreOwner } from "../engine/agent-files.ts";
import { composedNames, rootPackagePath, scriptsOf } from "../engine/scripts.ts";
import type { FileContent, Vfs } from "../engine/vfs.ts";
import type { Lockfile } from "../lockfile/schema.ts";

function textOf(content: FileContent | undefined): string {
  return typeof content === "string" ? content : new TextDecoder().decode(content);
}

function ownScripts(user: FileContent | undefined): Readonly<Record<string, string>> {
  try {
    return scriptsOf(textOf(user));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

/**
 * The base tree a merge starts from. The base Render always composes `check`, `fix` and `ci:local`,
 * but a Project last written by a CLI without them never had them, and the merge would read that as
 * the owner deleting them. The Lockfile tells the two apart whatever the owner edited: composing
 * records `aokit` as an owner of the root `package.json`. Without that owner the base takes no
 * composed script, except that a name the owner already uses takes the next Render's value, so the
 * owner's script is kept without a Conflict.
 */
export function baseWithoutUnknownScripts(
  lockfile: Lockfile,
  base: Vfs,
  next: Vfs,
  user: FileContent | undefined,
): Vfs {
  const entry = lockfile.files[rootPackagePath];
  const content = base.read(rootPackagePath);
  if (entry === undefined || entry.owners.includes(coreOwner) || typeof content !== "string") {
    return base;
  }
  const own = ownScripts(user);
  const rendered = scriptsOf(content);
  const upcoming = scriptsOf(next.read(rootPackagePath));
  let text = content;
  for (const name of composedNames) {
    const value = name in own ? upcoming[name] : undefined;
    if (rendered[name] !== value) {
      text = applyEdits(
        text,
        modify(text, ["scripts", name], value, {
          formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
        }),
      );
    }
  }
  const adjusted = base.clone();
  adjusted.write(rootPackagePath, text);
  return adjusted;
}
