import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";

import { runAdd } from "../../src/cli/commands/add.ts";
import { cliVersion } from "../../src/cli/version.ts";
import { runCreate } from "../../src/create/index.ts";
import type { RegistryAdapters } from "../../src/project/registry.ts";
import { runUpdate } from "../../src/update/run.ts";
import {
  cleanUp,
  createBundledProject,
  isolatedContext,
  namedRegistryCopy,
  readLockfileJson,
  served,
  snapshotTree,
  temporaryDirectory,
  multiCommandTimeoutMs,
} from "./support.ts";

afterEach(cleanUp);

const v1 = "1111111111111111111111111111111111111111";
const v2 = "2222222222222222222222222222222222222222";

/** A raw-file host serving acme/mods at both SHAs, and an ls-remote that counts its calls. */
async function githubFixture() {
  const raw = await temporaryDirectory("aokit-resolution-raw-");
  await namedRegistryCopy("acme", raw, join("acme", "mods", v1));
  await namedRegistryCopy("acme", raw, join("acme", "mods", v2));
  const server = served(raw);
  const git = { calls: [] as string[] };
  const adapters: RegistryAdapters = {
    github: {
      rawBaseUrl: server.url,
      lsRemote: (_url, ref) => {
        git.calls.push(ref);
        return Promise.resolve(`${v1}\trefs/tags/v1\n${v2}\trefs/tags/v2\n`);
      },
    },
  };
  return { adapters, git };
}

async function createFromGithub(adapters: RegistryAdapters, trust: string[]) {
  const context = await isolatedContext();
  const directory = join(await temporaryDirectory(), "app");
  const result = runCreate({
    directory,
    layout: "single",
    modules: ["oxc"],
    answers: [],
    registry: "github:acme/mods#v1",
    trust,
    dryRun: false,
    diff: false,
    install: false,
    version: cliVersion,
    env: context.env,
    adapters,
  });
  return { directory, context, result };
}

test(
  "create --registry github:…#ref without --trust fails with REGISTRY_UNTRUSTED",
  async () => {
    const { adapters } = await githubFixture();
    const { result } = await createFromGithub(adapters, []);
    const error: unknown = await result.catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: "REGISTRY_UNTRUSTED" });
  },
  multiCommandTimeoutMs,
);

test(
  "a github: Pin is recorded, a plain update never re-resolves it, update --registry moves it",
  async () => {
    const { adapters, git } = await githubFixture();
    const { directory, context, result } = await createFromGithub(adapters, ["github:acme/mods"]);
    await result;
    const created = await readLockfileJson(directory);
    expect(created.registries.acme).toMatchObject({
      source: `github:acme/mods#${v1}`,
      trusted: true,
    });
    expect(git.calls).toEqual(["v1"]);

    const update = {
      dir: directory,
      allowDirty: true,
      dryRun: false,
      diff: false,
      yes: true,
      install: false,
      cliVersion,
      adapters: { ...adapters, env: context.env },
    };
    const plain = await runUpdate(update);
    expect(plain.pins).toEqual([]);
    expect(git.calls).toEqual(["v1"]);
    expect((await readLockfileJson(directory)).registries.acme?.source).toBe(
      `github:acme/mods#${v1}`,
    );

    const planned = await runUpdate({ ...update, dryRun: true, registry: "github:acme/mods#v2" });
    expect(planned.pins).toEqual([
      { registry: "acme", from: `github:acme/mods#${v1}`, to: `github:acme/mods#${v2}` },
    ]);
    expect((await readLockfileJson(directory)).registries.acme?.source).toBe(
      `github:acme/mods#${v1}`,
    );

    const moved = await runUpdate({ ...update, registry: "github:acme/mods#v2" });
    expect(moved.applied).toBe(true);
    expect(moved.pins).toEqual(planned.pins);
    expect((await readLockfileJson(directory)).registries.acme).toMatchObject({
      source: `github:acme/mods#${v2}`,
      trusted: true,
    });
  },
  multiCommandTimeoutMs,
);

/** The parsed `add` input with every default. */
function addInput(directory: string, modules: string[], registry: string) {
  return {
    modules,
    directory,
    answer: [],
    registry,
    trust: ["github:acme/mods"],
    dryRun: false,
    diff: false,
    yes: true,
    allowDirty: true,
    install: false,
  };
}

async function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
}

test(
  "add --registry github:…#<other ref> never moves the Pin of the primary Registry",
  async () => {
    const { adapters } = await githubFixture();
    const { directory, context, result } = await createFromGithub(adapters, ["github:acme/mods"]);
    await result;
    const before = await snapshotTree(directory);
    const error = await failureOf(
      runAdd(context, addInput(directory, ["knip"], "github:acme/mods#v2"), adapters),
    );
    expect(error).toMatchObject({ code: "INVALID_INPUT" });
    expect(String(Reflect.get(Object(error), "fix"))).toContain("update --registry");
    expect(await snapshotTree(directory)).toEqual(before);
  },
  multiCommandTimeoutMs,
);

test(
  "add --registry github:…#<other ref> never moves the Pin of a secondary Registry",
  async () => {
    const { adapters } = await githubFixture();
    const context = await isolatedContext();
    const project = await createBundledProject(context);
    await runAdd(context, addInput(project, ["knip"], "github:acme/mods#v1"), adapters);
    const pinned = await readLockfileJson(project);
    expect(pinned.registries.acme?.source).toBe(`github:acme/mods#${v1}`);
    const before = await snapshotTree(project);
    const error = await failureOf(
      runAdd(context, addInput(project, ["docker"], "github:acme/mods#v2"), adapters),
    );
    expect(error).toMatchObject({ code: "INVALID_INPUT" });
    expect(await snapshotTree(project)).toEqual(before);
    await runAdd(context, addInput(project, ["docker"], "github:acme/mods#v1"), adapters);
    const after = await readLockfileJson(project);
    expect(after.registries.acme?.source).toBe(`github:acme/mods#${v1}`);
    expect(after.modules.docker?.registry).toBe("acme");
  },
  multiCommandTimeoutMs,
);
