import type { CapabilityGuard, ModuleManifest } from "@aokit/module";

import type { EngineModule } from "./ops.ts";

/** Every Capability the selected Modules provide. */
export function selectedCapabilities(
  modules: readonly Pick<EngineModule, "manifest">[],
): ReadonlySet<string> {
  return new Set(
    modules.flatMap(({ manifest }) => manifest.provides.map((provided) => provided.capability)),
  );
}

/**
 * Whether a guarded entry takes part in the Plan: all of its `when` Capabilities are provided and
 * none of its `unless` ones are. Matching is exact.
 */
export function isActive(guard: CapabilityGuard, capabilities: ReadonlySet<string>): boolean {
  return (
    (guard.when ?? []).every((capability) => capabilities.has(capability)) &&
    !(guard.unless ?? []).some((capability) => capabilities.has(capability))
  );
}

type Dependencies = NonNullable<ModuleManifest["deps"]>;

function activeDependencies(deps: Dependencies, capabilities: ReadonlySet<string>): Dependencies {
  return Object.fromEntries(
    Object.entries(deps).map(([type, section]) => [
      type,
      Object.fromEntries(
        Object.entries(section ?? {}).filter(([, entry]) => isActive(entry, capabilities)),
      ),
    ]),
  );
}

/**
 * The Modules with every file, Op and dependency entry that is guarded out removed, so nothing
 * later in the Plan build has to know about guards. `override` entries are kept as declared.
 */
export function withActiveEntries(modules: readonly EngineModule[]): EngineModule[] {
  const capabilities = selectedCapabilities(modules);
  return modules.map((module) => {
    const { manifest } = module;
    return {
      manifest: {
        ...manifest,
        files: manifest.files.filter((file) => isActive(file, capabilities)),
        ops: manifest.ops.filter((op) => isActive(op, capabilities)),
        deps:
          manifest.deps === undefined ? undefined : activeDependencies(manifest.deps, capabilities),
      },
      readFile: (from) => module.readFile(from),
    };
  });
}
