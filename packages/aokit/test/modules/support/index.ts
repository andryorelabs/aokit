import { existsSync, readdirSync, readFileSync } from "node:fs";
import { symlink } from "node:fs/promises";
import { join } from "node:path";

import { type Catalog, parseManifest } from "@aokit/module";
import { composeDraftCatalog } from "@aokit/module/catalog";

import type { EngineContext, EngineModule } from "../../../src/engine/index.ts";
import type { LayoutName } from "../../../src/engine/layout.ts";
import { formatterForSelection } from "../../../src/format/index.ts";
import { buildProject } from "../../../src/pipeline/index.ts";
import type { AnswerMap } from "../../../src/project/answers.ts";

type BuildResult = Awaited<ReturnType<typeof buildProject>>;

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..", "..");
const sourceRoot = join(repositoryRoot, "registry-src");

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };

/**
 * The draft Catalog Module tests resolve dependencies from: the latest Release Catalog plus the
 * `catalog.json` fragment of every Pending Module in `registry-src/`.
 */
export function draftCatalog(): Catalog {
  return composeDraftCatalog(sourceRoot);
}

async function loadModule(name: string): Promise<EngineModule> {
  const loaded: unknown = await import(join(sourceRoot, name, "module.ts"));
  if (typeof loaded !== "object" || loaded === null || !("default" in loaded)) {
    throw new Error(`Module ${name} has no default export`);
  }
  return {
    manifest: parseManifest(loaded.default),
    readFile: (from) => readFileSync(join(sourceRoot, name, from), "utf8"),
  };
}

async function loadAvailableModules(): Promise<EngineModule[]> {
  const names = readdirSync(sourceRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(sourceRoot, entry.name, "module.ts")))
    .map((entry) => entry.name)
    .toSorted();
  return Promise.all(names.map((name) => loadModule(name)));
}

/**
 * Links the repository's `tsgolint` into the `node_modules` of a scratch Project. The package is
 * linked next to `.bin`, because the shim Bun makes on Windows finds its script by a path relative
 * to the shim.
 */
export async function linkTypeAwareLinter(directory: string): Promise<void> {
  await Promise.all(
    [".bin", "oxlint-tsgolint"].map((name) =>
      symlink(
        join(repositoryRoot, "node_modules", name),
        join(directory, "node_modules", name),
        "dir",
      ),
    ),
  );
}

/**
 * Builds a selection of `registry-src/` Modules on an empty base with the draft Catalog, so a
 * Module test sees the dependencies its own `catalog.json` adds. `answers` defaults to none, so
 * every Module renders with its declared defaults. `format` runs the format phase of
 * `aokit create`.
 */
export async function buildSelection(
  names: readonly string[],
  layout: LayoutName,
  answers: AnswerMap = {},
  { format = false }: { readonly format?: boolean } = {},
): Promise<BuildResult> {
  const available = await loadAvailableModules();
  const formatter = format
    ? formatterForSelection({
        catalog: draftCatalog(),
        modules: available.map((module) => module.manifest),
      })
    : undefined;
  return buildProject({
    ...(formatter === undefined ? {} : { formatter }),
    selection: names,
    available,
    answers,
    layout,
    catalog: draftCatalog(),
    context,
    registry: {
      name: "official",
      source: "registry",
      release: draftCatalog().release ?? "0.0.0",
      minCliVersion: "0.1.0",
    },
  });
}
