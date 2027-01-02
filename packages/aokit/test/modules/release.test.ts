import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { cliVersion } from "../../src/cli/version.ts";
import { Vfs } from "../../src/engine/index.ts";
import { readLocalRegistry } from "../../src/registry/index.ts";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const sourceRoot = join(repositoryRoot, "registry-src");

function readJson(path: string): Record<string, unknown> & { release: unknown } {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null) throw new Error(`${path} is not an object`);
  return {
    ...Object.fromEntries(Object.entries(parsed)),
    release: "release" in parsed ? parsed.release : undefined,
  };
}

function openRegistry() {
  return readLocalRegistry(join(repositoryRoot, "registry"), { cliVersion });
}

describe("Release 2026.11.1", () => {
  test("the index keeps both Releases and the old and new Module versions", async () => {
    const registry = await openRegistry();
    for (const release of ["2026.11.0", "2026.11.1"]) {
      expect(registry.releases()).toContain(release);
    }
    for (const [name, version] of [
      ["vite-react", "1.0.0"],
      ["vite-react", "1.1.0"],
      ["oxc", "1.0.0"],
      ["oxc", "1.0.1"],
    ] as const) {
      expect(registry.version(name, version)).toBeDefined();
    }
  });

  test("the Catalog equals 2026.11.0's apart from the release name", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.11.0.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.11.1.json"));
    expect({ ...next, release: previous.release }).toEqual(previous);
    expect(next.release).toBe("2026.11.1");
  });

  test("vite-react 1.1.0 declares the after Migration and the router Extension point file", async () => {
    const registry = await openRegistry();
    const manifest = registry.version("vite-react", "1.1.0")?.manifest;
    expect(manifest?.migrations).toEqual([
      {
        from: ">=1.0.0 <1.1.0",
        to: "1.1.0",
        stage: "after",
        script: "migrations/routes-to-router.after.js",
      },
    ]);
    const routes = manifest?.extensionPoints.find((point) => point.name === "web.routes");
    expect(routes?.file).toBe("src/router.tsx");
  });

  test("the Migration rewrites ./routes imports in the web Target only", async () => {
    const registry = await openRegistry();
    const script = registry
      .version("vite-react", "1.1.0")
      ?.migrationScript("migrations/routes-to-router.after.js");
    if (script === undefined) throw new Error("missing script");
    const loaded: unknown = await import(script);
    if (typeof loaded !== "object" || loaded === null || !("default" in loaded)) {
      throw new Error("script has no default export");
    }
    const exported: unknown = loaded.default;
    if (typeof exported !== "function") throw new Error("default export is not a function");
    const vfs = new Vfs();
    vfs.write("apps/web/src/router.tsx", "export const routes = [];\n");
    vfs.write("apps/web/src/app.tsx", 'import { routes } from "./routes";\n');
    vfs.write("apps/web/src/lazy.ts", "const mod = import('./routes');\n");
    vfs.write("apps/api/src/app.ts", 'import { routes } from "./routes";\n');
    const adapter = {
      read: (path: string) => {
        const content = vfs.read(path);
        return typeof content === "string" ? content : undefined;
      },
      write: (path: string, content: string) => {
        vfs.write(path, content);
      },
      delete: (path: string) => vfs.delete(path),
      list: (prefix = "") => vfs.paths().filter((path) => path.startsWith(prefix)),
    };
    Reflect.apply(exported, undefined, [
      { vfs: adapter, answers: {}, context: { now: new Date(0), random: () => 0 } },
    ]);
    expect(vfs.read("apps/web/src/app.tsx")).toBe('import { routes } from "./router";\n');
    expect(vfs.read("apps/web/src/lazy.ts")).toBe("const mod = import('./router');\n");
    expect(vfs.read("apps/api/src/app.ts")).toBe('import { routes } from "./routes";\n');
  });
});

describe("Release 2026.12.0", () => {
  test("the index keeps every earlier Release and adds 2026.12.0", async () => {
    const registry = await openRegistry();
    for (const release of ["2026.11.0", "2026.11.1", "2026.11.2", "2026.12.0"]) {
      expect(registry.releases()).toContain(release);
    }
  });

  test("the Catalog extends 2026.11.2, keeps its pin groups and maps every Module", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.11.2.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.0.json"));
    expect(next.release).toBe("2026.12.0");
    expect(next.pinGroups).toMatchObject(
      z.record(z.string(), z.array(z.string())).parse(previous.pinGroups),
    );
    const previousDependencies = z.record(z.string(), z.string()).parse(previous.dependencies);
    const nextDependencies = z.record(z.string(), z.string()).parse(next.dependencies);
    expect(nextDependencies).toMatchObject(previousDependencies);
    const names = Object.keys(nextDependencies);
    expect(names).toEqual(names.toSorted());
    expect(z.record(z.string(), z.string()).parse(next.modules).tailwind4).toBe("2.0.0");
  });

  test("tailwind4 2.0.0 ships and 1.x stays published", async () => {
    const registry = await openRegistry();
    expect(registry.version("tailwind4", "2.0.0")).toBeDefined();
    expect(registry.version("tailwind4", "1.0.0")).toBeDefined();
  });

  test("a remaining Catalog fragment never redefines a dependency of the 2026.12.0 Catalog", () => {
    const releasedCatalog = readJson(join(sourceRoot, "catalog", "2026.12.0.json"));
    const released = z.record(z.string(), z.string()).parse(releasedCatalog.dependencies);
    const releasedPinGroups = z
      .record(z.string(), z.array(z.string()))
      .parse(releasedCatalog.pinGroups);
    const fragmentSchema = z.object({
      dependencies: z.record(z.string(), z.string()),
      pinGroups: z.record(z.string(), z.array(z.string())).optional(),
    });
    const redefined = readdirSync(sourceRoot, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(sourceRoot, entry.name, "catalog.json")),
      )
      .flatMap((entry) => {
        const fragment = fragmentSchema.parse(
          JSON.parse(readFileSync(join(sourceRoot, entry.name, "catalog.json"), "utf8")),
        );
        return [
          ...Object.keys(fragment.dependencies).filter((name) => name in released),
          ...Object.keys(fragment.pinGroups ?? {}).filter((name) => name in releasedPinGroups),
        ].map((name) => `${entry.name}: ${name}`);
      });
    expect(redefined).toEqual([]);
  });
});

describe("Release 2026.12.1", () => {
  const newModules = [
    "eslint-react",
    "fontsource",
    "hono-zod-validator",
    "msw",
    "next-themes",
    "shadcn-lint",
    "vitest-react",
  ];

  test("the index keeps every earlier Release and adds 2026.12.1", async () => {
    const registry = await openRegistry();
    for (const release of ["2026.11.0", "2026.11.1", "2026.11.2", "2026.12.0", "2026.12.1"]) {
      expect(registry.releases()).toContain(release);
    }
  });

  test("the Catalog extends 2026.12.0, keeps its pin groups and maps every Module", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.0.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.1.json"));
    expect(next.release).toBe("2026.12.1");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    const previousDependencies = z.record(z.string(), z.string()).parse(previous.dependencies);
    const nextDependencies = z.record(z.string(), z.string()).parse(next.dependencies);
    expect(nextDependencies).toMatchObject(previousDependencies);
    expect(Object.keys(nextDependencies)).toEqual(Object.keys(nextDependencies).toSorted());
    const modules = z.record(z.string(), z.string()).parse(next.modules);
    for (const name of newModules) expect(modules[name]).toBe("1.0.0");
  });

  test("the seven new Modules ship", async () => {
    const registry = await openRegistry();
    for (const name of newModules) expect(registry.version(name, "1.0.0")).toBeDefined();
  });

  test("Modules that gained a fragment are bumped and the old version stays published", async () => {
    const registry = await openRegistry();
    for (const [name, version] of [
      ["eslint", "1.1.0"],
      ["oxc", "1.2.0"],
      ["tsdown", "1.1.0"],
      ["vitest", "1.1.0"],
    ] as const) {
      expect(registry.version(name, version)).toBeDefined();
      expect(registry.version(name, "1.0.0")).toBeDefined();
    }
  });

  test("a Catalog fragment is left only for a Pending Module version", async () => {
    const registry = await openRegistry();
    const published = new Set(registry.releases());
    expect(published.size).toBeGreaterThan(0);
    const index = readJson(join(repositoryRoot, "registry", "index.json"));
    const indexModules = z
      .record(z.string(), z.object({ versions: z.record(z.string(), z.unknown()) }))
      .parse(index.modules);
    const leftovers = readdirSync(sourceRoot, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(sourceRoot, entry.name, "catalog.json")),
      )
      .filter((entry) => {
        const source = readFileSync(join(sourceRoot, entry.name, "module.ts"), "utf8");
        const version = /version: "([^"]+)"/.exec(source)?.[1] ?? "";
        return Object.hasOwn(indexModules[entry.name]?.versions ?? {}, version);
      })
      .map((entry) => entry.name);
    expect(leftovers).toEqual([]);
  });
});

/**
 * The version every `registry-src/<name>/module.ts` declares, keyed by Module name.
 */
function moduleSourceVersions(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(sourceRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "catalog")
      .map((entry) => {
        const source = readFileSync(join(sourceRoot, entry.name, "module.ts"), "utf8");
        return [entry.name, /version: "([^"]+)"/.exec(source)?.[1] ?? ""] as const;
      }),
  );
}

/**
 * Whether the Module is Pending (ADR-0024): it has a `registry-src/<name>/catalog.json` fragment.
 */
function isPendingModule(name: string): boolean {
  return existsSync(join(sourceRoot, name, "catalog.json"));
}

/**
 * The entries of a Module version map whose Module is not Pending.
 */
function withoutPending(versions: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(versions).filter(([name]) => !isPendingModule(name)));
}

describe("Release 2026.12.2", () => {
  /**
   * The one released dependency 2026.12.2 changes, the exception to the superset check: oxlint
   * moves to the toolchain version the shipped baseline `oxlintrc.json` is validated against.
   */
  const raisedDependencies = { oxlint: "1.92.0" };

  test("the index keeps every earlier Release and adds 2026.12.2", async () => {
    const registry = await openRegistry();
    for (const release of [
      "2026.11.0",
      "2026.11.1",
      "2026.11.2",
      "2026.12.0",
      "2026.12.1",
      "2026.12.2",
    ]) {
      expect(registry.releases()).toContain(release);
    }
  });

  test("the Catalog extends 2026.12.1 apart from the raised oxlint and keeps its pin groups", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.1.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.2.json"));
    expect(next.release).toBe("2026.12.2");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    const previousDependencies = z.record(z.string(), z.string()).parse(previous.dependencies);
    const nextDependencies = z.record(z.string(), z.string()).parse(next.dependencies);
    expect(previousDependencies.oxlint).toBe("1.90.0");
    expect(nextDependencies).toMatchObject({ ...previousDependencies, ...raisedDependencies });
    expect(Object.keys(nextDependencies)).toEqual(Object.keys(nextDependencies).toSorted());
  });

  test("every mapped Module version stays published", async () => {
    const registry = await openRegistry();
    for (const release of ["2026.12.1", "2026.12.2"]) {
      const catalog = readJson(join(sourceRoot, "catalog", `${release}.json`));
      for (const [name, version] of Object.entries(
        z.record(z.string(), z.string()).parse(catalog.modules),
      )) {
        expect(registry.version(name, version)).toBeDefined();
      }
    }
    expect(registry.version("release-skills", "1.0.0")).toBeDefined();
  });
});

describe("Release 2026.12.3", () => {
  /**
   * The dependencies 2026.12.3 adds, all from the Catalog fragments of the Modules it ships.
   */
  const addedDependencies = {
    "@astrojs/ts-content-mapper": "^0.2.1",
    "@t3-oss/env-nextjs": "^0.13.11",
    shadcn: "^4.24.1",
    typescript7: "npm:typescript@7.1.0-beta",
  };

  test("the index keeps every earlier Release and adds 2026.12.3", async () => {
    const registry = await openRegistry();
    for (const release of [
      "2026.11.0",
      "2026.11.1",
      "2026.11.2",
      "2026.12.0",
      "2026.12.1",
      "2026.12.2",
      "2026.12.3",
    ]) {
      expect(registry.releases()).toContain(release);
    }
  });

  test("the Catalog extends 2026.12.2 with the fragment dependencies and the typescript7 pin group", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.2.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.3.json"));
    expect(next.release).toBe("2026.12.3");
    const pinGroups = z.record(z.string(), z.array(z.string()));
    expect(pinGroups.parse(next.pinGroups)).toEqual({
      ...pinGroups.parse(previous.pinGroups),
      typescript7: ["typescript7"],
    });
    const dependencies = z.record(z.string(), z.string());
    const nextDependencies = dependencies.parse(next.dependencies);
    expect(nextDependencies).toEqual({
      ...dependencies.parse(previous.dependencies),
      ...addedDependencies,
    });
    expect(Object.keys(nextDependencies)).toEqual(Object.keys(nextDependencies).toSorted());
  });

  test("every mapped Module version stays published", async () => {
    const registry = await openRegistry();
    const catalog = readJson(join(sourceRoot, "catalog", "2026.12.3.json"));
    for (const [name, version] of Object.entries(
      z.record(z.string(), z.string()).parse(catalog.modules),
    )) {
      expect(registry.version(name, version)).toBeDefined();
    }
    expect(registry.version("wxt-web", "1.0.0")).toBeDefined();
  });
});

describe("Release 2026.12.4", () => {
  /**
   * The dependencies 2026.12.4 adds, all from the Catalog fragments of the Modules it ships.
   */
  const addedDependencies = {
    "@posthog/nextjs-config": "^2.0.1",
    "@trigger.dev/build": "^4.9.10",
    auth: "^1.7.32",
    "posthog-node": "^6.13.5",
    "server-only": "^0.0.1",
  };

  /**
   * The released dependencies 2026.12.4 raises, the exception to the superset check.
   */
  const raisedDependencies = {
    "@trigger.dev/sdk": "^4.9.10",
    "better-auth": "^1.7.32",
    next: "^16.5.3",
    "next-intl": "^4.17.5",
    "posthog-js": "^1.467.13",
    resend: "^6.51.2",
    "trigger.dev": "^4.9.10",
  };

  test("the Catalog extends 2026.12.3 apart from the raised ranges and keeps its pin groups", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.3.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.4.json"));
    expect(next.release).toBe("2026.12.4");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    const dependencies = z.record(z.string(), z.string());
    const nextDependencies = dependencies.parse(next.dependencies);
    expect(nextDependencies).toEqual({
      ...dependencies.parse(previous.dependencies),
      ...addedDependencies,
      ...raisedDependencies,
    });
    expect(Object.keys(nextDependencies)).toEqual(Object.keys(nextDependencies).toSorted());
  });

  test("packages released together share one range", () => {
    const next = readJson(join(sourceRoot, "catalog", "2026.12.4.json"));
    const dependencies = z.record(z.string(), z.string()).parse(next.dependencies);
    expect(dependencies.auth).toBe(dependencies["better-auth"]);
    expect(dependencies["@trigger.dev/build"]).toBe(dependencies["@trigger.dev/sdk"]);
    expect(dependencies["trigger.dev"]).toBe(dependencies["@trigger.dev/sdk"]);
  });

  test("every mapped Module version stays published", async () => {
    const registry = await openRegistry();
    const catalog = readJson(join(sourceRoot, "catalog", "2026.12.4.json"));
    for (const [name, version] of Object.entries(
      z.record(z.string(), z.string()).parse(catalog.modules),
    )) {
      expect(registry.version(name, version)).toBeDefined();
    }
    expect(registry.version("better-auth", "2.0.0")).toBeDefined();
  });
});

describe("Release 2026.12.5", () => {
  test("the Catalog keeps the dependencies and pin groups of 2026.12.4", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.4.json"));
    const next = readJson(join(sourceRoot, "catalog", "2026.12.5.json"));
    expect(next.release).toBe("2026.12.5");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    expect(next.dependencies).toEqual(previous.dependencies);
  });

  test("every mapped Module version stays published", async () => {
    const registry = await openRegistry();
    const catalog = readJson(join(sourceRoot, "catalog", "2026.12.5.json"));
    for (const [name, version] of Object.entries(
      z.record(z.string(), z.string()).parse(catalog.modules),
    )) {
      expect(registry.version(name, version)).toBeDefined();
    }
    for (const added of ["agent-hooks", "agent-setup", "codex", "emet"]) {
      expect(registry.version(added, "1.0.0")).toBeDefined();
    }
  });
});

describe("Release 2027.1.0", () => {
  test("the Catalog keeps the dependencies and pin groups of 2026.12.5", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2026.12.5.json"));
    const next = readJson(join(sourceRoot, "catalog", "2027.1.0.json"));
    expect(next.release).toBe("2027.1.0");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    expect(next.dependencies).toEqual(previous.dependencies);
  });

  test("every mapped Module version stays published", async () => {
    const registry = await openRegistry();
    const catalog = readJson(join(sourceRoot, "catalog", "2027.1.0.json"));
    for (const [name, version] of Object.entries(
      z.record(z.string(), z.string()).parse(catalog.modules),
    )) {
      expect(registry.version(name, version)).toBeDefined();
    }
    for (const added of ["integration-tests", "vitest-browser"]) {
      expect(registry.version(added, "1.0.0")).toBeDefined();
    }
  });
});

describe("Release 2027.1.1", () => {
  test("the index keeps every earlier Release, adds 2027.1.1 as latest and requires CLI 0.5.1", async () => {
    const registry = await openRegistry();
    for (const release of [
      "2026.11.0",
      "2026.11.1",
      "2026.11.2",
      "2026.12.0",
      "2026.12.1",
      "2026.12.2",
      "2026.12.3",
      "2026.12.4",
      "2026.12.5",
      "2027.1.0",
      "2027.1.1",
    ]) {
      expect(registry.releases()).toContain(release);
    }
    expect(registry.release).toBe("2027.1.1");
    expect(readJson(join(repositoryRoot, "registry", "index.json")).minCliVersion).toBe("0.5.1");
  });

  test("the Catalog keeps the dependencies and pin groups of 2027.1.0", () => {
    const previous = readJson(join(sourceRoot, "catalog", "2027.1.0.json"));
    const next = readJson(join(sourceRoot, "catalog", "2027.1.1.json"));
    expect(next.release).toBe("2027.1.1");
    expect(next.pinGroups).toEqual(previous.pinGroups);
    expect(next.dependencies).toEqual(previous.dependencies);
  });

  test("the Catalog maps every Module to its source version", async () => {
    const registry = await openRegistry();
    const next = readJson(join(sourceRoot, "catalog", "2027.1.1.json"));
    const nextModules = z.record(z.string(), z.string()).parse(next.modules);
    expect(withoutPending(nextModules)).toEqual(withoutPending(moduleSourceVersions()));
    for (const [name, version] of Object.entries(nextModules)) {
      expect(registry.version(name, version)).toBeDefined();
    }
    for (const [name, version] of [
      ["better-auth", "2.0.2"],
      ["next", "1.4.1"],
      ["prisma", "1.2.1"],
      ["t3-env", "1.1.2"],
    ] as const) {
      expect(registry.version(name, version)).toBeDefined();
    }
  });
});
