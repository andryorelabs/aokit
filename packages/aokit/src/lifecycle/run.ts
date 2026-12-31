import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { conflictFile } from "../apply/conflicts.ts";
import { apply, lockfileName, type ConflictWrite } from "../apply/index.ts";
import { lockfileMissingError } from "../cli/errors.ts";
import type { Plan } from "../engine/plan.ts";
import { rootPackagePath } from "../engine/scripts.ts";
import { Vfs, type FileContent } from "../engine/vfs.ts";
import { processEnvironment } from "../env.ts";
import { assertCleanTree, openGit } from "../git/index.ts";
import { readLockfile } from "../lockfile/index.ts";
import type { Lockfile } from "../lockfile/schema.ts";
import { mergeProject, type DriftOf } from "../merge/index.ts";
import { createMerger } from "../merger/index.ts";
import type { BuiltProject } from "../pipeline/build.ts";
import { unifiedDiff } from "../project/diff.ts";
import { runInstall } from "../project/install.ts";
import { abortUpdate, writeUpdateMarker, type MarkerKind } from "../update/state.ts";
import { baseWithoutUnknownScripts } from "./composed-base.ts";

/** How a command produces the two Renders the merge works from. */
interface LifecycleRender {
  /** The Render at the Lockfile's state; `undefined` when the command has no base (recopy). */
  base(lockfile: Lockfile): Promise<BuiltProject | undefined>;
  /** The Render the Project moves to. */
  next(lockfile: Lockfile, base: BuiltProject | undefined): Promise<BuiltProject>;
}

/** Inputs of {@link runLifecycle}. */
export interface LifecycleInput {
  readonly dir: string;
  readonly render: LifecycleRender;
  readonly driftOf: DriftOf;
  readonly allowDirty: boolean;
  /** Builds and returns the Plan without writing anything. */
  readonly dryRun: boolean;
  /** Returns the unified diff of the Plan; nothing is written. */
  readonly diff: boolean;
  /** Runs `bun install` after a Plan that changed `package.json`. */
  readonly install: boolean;
  /** Replaces the default `bun install` runner. */
  readonly installer?: (directory: string) => Promise<void>;
  /** Old path to new path, Project-relative and Target-resolved; see `mergeProject`. */
  readonly renames?: ReadonlyMap<string, string>;
  /**
   * Runs after the base Render and before the next one (the `before` Migrations). The edits it
   * returns, path to new content or `undefined` for a deletion, replace what the merge reads from
   * the user's tree.
   */
  readonly beforeNext?: (context: MigrationHookContext) => Promise<UserEdits | undefined>;
  /** Runs on the merged result before it is applied (the `after` Migrations and confirmation). */
  readonly afterMerge?: (
    merged: MergeProjectResult,
    context: MigrationHookContext,
  ) => Promise<MergeProjectResult>;
  /**
   * Keeps the stash and writes the update marker when the apply leaves Conflicts, so
   * `update --abort` can undo it.
   */
  readonly keepStashOnConflict?: boolean;
  /** The kind the undo marker records; defaults to `update`. */
  readonly markerKind?: MarkerKind;
  /** Project-relative seed path to its new path; the merge moves them unmerged. */
  readonly seedMoves?: ReadonlyMap<string, string>;
}

/** What the merge procedure produced; the `after` hook may amend it. */
export type MergeProjectResult = Awaited<ReturnType<typeof mergeProject>>;

/** User-side file edits a Migration made, keyed by Project-relative path. */
export type UserEdits = ReadonlyMap<string, FileContent | undefined>;

/** What the Migration hooks of {@link runLifecycle} receive. */
interface MigrationHookContext {
  readonly lockfile: Lockfile;
  readonly base: BuiltProject | undefined;
}

/** What {@link runLifecycle} did. */
export interface LifecycleResult {
  readonly plan: Plan;
  readonly conflicts: ConflictWrite[];
  readonly warnings: string[];
  readonly lockfile: Lockfile;
  /** Unified diff of the Plan; set when `dryRun` or `diff` was requested. */
  readonly diff?: string;
  /** True when the Plan was written to disk. */
  readonly applied: boolean;
  /** True when `bun install` ran. */
  readonly installed: boolean;
  /** True when the stash was kept and the update marker written because of Conflicts. */
  readonly stashKept: boolean;
}

async function readUserFile(dir: string, path: string): Promise<FileContent | undefined> {
  try {
    return new Uint8Array(await readFile(join(dir, path)));
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["ENOENT", "EISDIR"].includes(String(error.code))
    ) {
      return undefined;
    }
    throw error;
  }
}

async function readProjectLockfile(dir: string): Promise<Lockfile> {
  const parsed = await readLockfile(join(dir, lockfileName));
  if (parsed === null) {
    throw lockfileMissingError();
  }
  return parsed.lockfile;
}

function packageJsonChanged(plan: Plan): boolean {
  return plan.changes.some(
    (change) =>
      (change.path === "package.json" || change.path.endsWith("/package.json")) &&
      change.type !== "delete",
  );
}

/**
 * The orchestrator shared by add, remove and recopy: clean tree, base Render, next Render, merge,
 * transactional apply, conflict writer, install. Conflicts are returned, not thrown, so the command
 * decides the exit code (`MERGE_CONFLICTS`). With `dryRun` or `diff` nothing is written.
 */
export async function runLifecycle(input: LifecycleInput): Promise<LifecycleResult> {
  const lockfile = await readProjectLockfile(input.dir);
  const clean = await assertCleanTree(input.dir, { allowDirty: input.allowDirty, lockfile });
  const base = await input.render.base(lockfile);
  const hookContext: MigrationHookContext = { lockfile, base };
  const edits: UserEdits =
    (await input.beforeNext?.(hookContext)) ?? new Map<string, FileContent | undefined>();
  const next = await input.render.next(lockfile, base);
  const repository = await openGit(input.dir);
  const readUser = (path: string): Promise<FileContent | undefined> =>
    edits.has(path) ? Promise.resolve(edits.get(path)) : readUserFile(input.dir, path);
  const premerged = await mergeProject({
    base:
      base === undefined
        ? Vfs.empty()
        : baseWithoutUnknownScripts(
            lockfile,
            base.plan.vfs,
            next.plan.vfs,
            await readUser(rootPackagePath),
          ),
    next,
    readUser,
    lockfile,
    merger: createMerger(repository === null ? {} : { git: repository }),
    driftOf: input.driftOf,
    ...(input.renames === undefined ? {} : { renames: input.renames }),
    ...(input.seedMoves === undefined ? {} : { seedMoves: input.seedMoves }),
  });
  const merged = (await input.afterMerge?.(premerged, hookContext)) ?? premerged;
  const warnings = [...(clean.warning === undefined ? [] : [clean.warning]), ...merged.warnings];
  const result = {
    plan: merged.plan,
    conflicts: merged.conflicts,
    warnings,
    lockfile: merged.lockfile,
  };
  if (input.dryRun || input.diff) {
    return {
      ...result,
      diff: unifiedDiff(merged.plan),
      applied: false,
      installed: false,
      stashKept: false,
    };
  }
  const keepStash = input.keepStashOnConflict === true && merged.conflicts.length > 0;
  const previousLockfile = keepStash ? await readFile(join(input.dir, lockfileName), "utf8") : "";
  const applied = await apply(merged.plan, merged.lockfile, input.dir, {
    ...(repository === null ? {} : { git: repository }),
    conflicts: merged.conflicts,
    keepStash,
  });
  if (keepStash && applied.stash !== undefined) {
    await writeUpdateMarker(input.dir, repository ?? undefined, {
      stashDirectory: applied.stash.directory,
      conflictedPaths: merged.conflicts.map((conflict) => conflict.path),
      newSiblingPaths: merged.conflicts
        .filter((conflict) => conflict.merged === undefined)
        .map(conflictFile),
      kind: input.markerKind ?? "update",
      createdPaths: [...applied.stash.created],
      previousLockfile,
    });
  }
  const shouldInstall = input.install && packageJsonChanged(merged.plan);
  if (shouldInstall)
    await (input.installer ?? ((dir) => runInstall(dir, processEnvironment())))(input.dir);
  return { ...result, applied: true, installed: shouldInstall, stashKept: keepStash };
}

/**
 * Undoes a conflicted lifecycle command and drops a saved Plan; `null` when there was nothing to
 * abort. Fails with `INVALID_INPUT` when the marker belongs to the other kind.
 */
export async function abortLifecycle(
  directory: string,
  kind: MarkerKind,
): Promise<{ restored: string[] } | null> {
  return abortUpdate(directory, (await openGit(directory)) ?? undefined, kind);
}
