import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { runCommand } from "../../src/cli/command.ts";
import type { CommandContext } from "../../src/cli/command.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { cliVersion } from "../../src/cli/version.ts";
import type { Lockfile } from "../../src/lockfile/schema.ts";
import { bundledRegistryPath } from "../../src/registry/bundled.ts";
import type { Integrity } from "../../src/registry/integrity.ts";
import { readProjectLockfile } from "../helpers/registry-json.ts";
import {
  editJson,
  type ServedRegistry,
  serveRegistry,
} from "../registry-remote/served-registry.ts";

const temporaryDirectories: string[] = [];
const servers: ServedRegistry[] = [];
const savedEnvironment = {
  XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
};

/**
 * Timeout of the tests that run several whole commands, each reading and verifying the Registry.
 * They are legitimately slow: they pass the 5 s default on loaded Windows and macOS runners. A test
 * that times out keeps running while {@link cleanUp} stops its servers and deletes its
 * directories, which then shows up as unrelated `ECONNREFUSED` and `ENOENT` failures.
 */
export const multiCommandTimeoutMs = 15_000;

/** A fresh directory removed by {@link cleanUp}. */
export async function temporaryDirectory(prefix = "aokit-resolution-"): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), prefix));
  temporaryDirectories.push(path);
  return path;
}

/** Stops every server, restores the environment and removes every temporary directory. */
export async function cleanUp(): Promise<void> {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
  for (const [name, value] of Object.entries(savedEnvironment)) {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
}

/**
 * A command context whose Module cache and user config live in fresh directories. `process.env`
 * points at the same ones, for the commands that read Registries without the context.
 */
export async function isolatedContext(): Promise<CommandContext> {
  const cache = await temporaryDirectory("aokit-resolution-cache-");
  const config = await temporaryDirectory("aokit-resolution-config-");
  process.env.XDG_CACHE_HOME = cache;
  process.env.XDG_CONFIG_HOME = config;
  return {
    version: cliVersion,
    env: { XDG_CACHE_HOME: cache, XDG_CONFIG_HOME: config },
    commands: [],
  };
}

/**
 * The bundled Registry under `root/subpath` with an index that declares `name`. Only `index.json`
 * is a copy, so a test may edit it and nothing else: `catalog` and `modules` link to the bundled
 * directories (junctions on Windows), because copying every Module file is the slowest setup step.
 */
export async function namedRegistryCopy(
  name: string,
  root?: string,
  subpath = "",
): Promise<string> {
  const base = root ?? (await temporaryDirectory("aokit-resolution-registry-"));
  const target = join(base, subpath);
  await mkdir(target, { recursive: true });
  await Promise.all([
    copyFile(join(bundledRegistryPath, "index.json"), join(target, "index.json")),
    ...["catalog", "modules"].map((directory) =>
      symlink(join(bundledRegistryPath, directory), join(target, directory), "junction"),
    ),
  ]);
  await editJson(join(target, "index.json"), (index) => {
    index.name = name;
  });
  return base;
}

/** Serves `root` over loopback HTTP until {@link cleanUp}. */
export function served(root: string): ServedRegistry {
  const server = serveRegistry(root);
  servers.push(server);
  return server;
}

/** Creates a Project from the bundled Registry with `oxc`. */
export async function createBundledProject(context: CommandContext): Promise<string> {
  const directory = join(await temporaryDirectory(), "app");
  const envelope = await runCommand(createCommand, context, {
    directory,
    modules: "oxc",
    yes: true,
    install: false,
    git: false,
  });
  if (!envelope.ok) throw new Error(`create failed: ${JSON.stringify(envelope)}`);
  await rm(join(directory, "README.md"));
  return directory;
}

/** Every file of a directory, by relative path, as bytes. */
export async function snapshotTree(root: string): Promise<Map<string, string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    // oxlint-disable-next-line eslint/no-await-in-loop -- a small test tree, read in order
    files.set(relative(root, path), (await readFile(path)).toString("base64"));
  }
  return files;
}

/** The integrity a Lockfile records for a Module. */
export function lockedIntegrity(lockfile: Lockfile, moduleName: string): Integrity {
  const recorded = lockfile.modules[moduleName]?.integrity;
  const prefix = "sha256-";
  if (recorded === undefined || !recorded.startsWith(prefix)) {
    throw new Error(`the Lockfile records no integrity for ${moduleName}`);
  }
  return `${prefix}${recorded.slice(prefix.length)}`;
}

/** The parsed `aokit.lock.json` of a Project. */
export async function readLockfileJson(directory: string): Promise<Lockfile> {
  return readProjectLockfile(directory);
}
