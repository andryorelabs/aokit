import { EngineError } from "./errors.ts";
import type { FileContent, VfsFile, WriteOptions } from "./vfs.ts";

/** The Capability that asks for the Codex copy of every skill. */
const codexCapability = "agent:codex";

const sourceDirectory = ".claude/skills/";
const mirrorDirectory = ".agents/skills/";

/** The part of the VFS the mirror needs; a `Vfs` satisfies it. */
export interface SkillsTree {
  paths(): string[];
  get(path: string): VfsFile | undefined;
  write(path: string, content: FileContent, options?: WriteOptions): void;
  /** Names of the Modules that wrote `path`, used to name them in an error. */
  writersOf?(path: string): readonly string[];
}

function assertMirrorUntouched(tree: SkillsTree): void {
  const path = tree.paths().find((candidate) => candidate.startsWith(mirrorDirectory));
  if (path === undefined) {
    return;
  }
  const modules = tree.writersOf?.(path) ?? [];
  const writer = modules.length > 0 ? `Module "${modules.join('", "')}"` : "A Module";
  throw new EngineError(
    "engine.path-collision",
    `${writer} writes "${path}", but aokit fills "${mirrorDirectory}" from "${sourceDirectory}" when "${codexCapability}" is selected. Write the skill to "${sourceDirectory}" instead.`,
    modules,
  );
}

/**
 * Copies every `.claude/skills/**` file to `.agents/skills/**`, where Codex reads skills, with the
 * same content and Ownership mode. Does nothing without `agent:codex`, and fails when something
 * else already wrote to the mirror directory. See ADR-0020.
 */
export function mirrorSkills(tree: SkillsTree, capabilities: ReadonlySet<string>): void {
  if (!capabilities.has(codexCapability)) {
    return;
  }
  assertMirrorUntouched(tree);
  for (const path of tree.paths().filter((candidate) => candidate.startsWith(sourceDirectory))) {
    const file = tree.get(path);
    if (file !== undefined) {
      tree.write(`${mirrorDirectory}${path.slice(sourceDirectory.length)}`, file.content, {
        ownership: file.ownership,
        volatile: file.volatile,
        ...(file.mode === undefined ? {} : { mode: file.mode }),
      });
    }
  }
}
