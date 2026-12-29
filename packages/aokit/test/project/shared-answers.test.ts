import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { type ModuleManifest, parseManifest } from "@aokit/module";

import { runCommand } from "../../src/cli/command.ts";
import { addCommand } from "../../src/cli/commands/add.ts";
import { createCommand } from "../../src/cli/commands/create.ts";
import { completeAnswers, parseAnswers } from "../../src/project/answers.ts";
import {
  builtRegistry,
  cleanTemporaryDirectories,
  commandContext,
  temporaryDirectory,
} from "../diff/support.ts";
import { parseLockfileJson } from "../helpers/registry-json.ts";

const trunk = { type: "select", choices: ["main", "develop"], default: "main" };

function moduleWith(name: string, answers: Record<string, unknown>): ModuleManifest {
  return parseManifest({ name, version: "1.0.0", description: "Fixture Module.", answers });
}

/** The error a call throws, as the fields a user sees. */
function errorOf(call: () => unknown): unknown {
  try {
    call();
  } catch (thrown) {
    return thrown;
  }
  throw new Error("expected the call to throw");
}

afterAll(cleanTemporaryDirectories);

describe("shared Answers of one selection", () => {
  const modules = [moduleWith("ci", { trunk }), moduleWith("bot", { trunk })];

  test("a value given to one Module fills every Module that declares the key", () => {
    expect(completeAnswers(parseAnswers(["ci.trunk=develop"], modules), modules)).toEqual({
      ci: { trunk: "develop" },
      bot: { trunk: "develop" },
    });
  });

  test("different explicit values are INVALID_INPUT naming both Modules", () => {
    const error = errorOf(() => parseAnswers(["ci.trunk=develop", "bot.trunk=main"], modules));
    expect(error).toMatchObject({ code: "INVALID_INPUT" });
    expect(String(error)).toContain("ci.trunk=develop");
    expect(String(error)).toContain("bot.trunk=main");
  });

  test("equal explicit values are accepted", () => {
    expect(parseAnswers(["ci.trunk=develop", "bot.trunk=develop"], modules)).toEqual({
      ci: { trunk: "develop" },
      bot: { trunk: "develop" },
    });
  });

  test.each([
    ["type", { type: "string", default: "main" }],
    ["choices", { type: "select", choices: ["main", "next"], default: "main" }],
  ])("declarations that differ in %s are INVALID_INPUT, even with no value given", (_, other) => {
    const differing = [moduleWith("ci", { trunk }), moduleWith("bot", { trunk: other })];
    expect(errorOf(() => completeAnswers({}, differing))).toMatchObject({ code: "INVALID_INPUT" });
  });

  test("the order of the choices does not matter", () => {
    const reordered = { ...trunk, choices: ["develop", "main"] };
    const pair = [moduleWith("ci", { trunk }), moduleWith("bot", { trunk: reordered })];
    expect(completeAnswers({}, pair)).toEqual({ ci: { trunk: "main" }, bot: { trunk: "main" } });
  });

  test("different defaults need an explicit value", () => {
    const other = { ...trunk, default: "develop" };
    const pair = [moduleWith("ci", { trunk }), moduleWith("bot", { trunk: other })];
    expect(errorOf(() => completeAnswers({}, pair))).toMatchObject({ code: "INVALID_INPUT" });
    expect(completeAnswers(parseAnswers(["ci.trunk=main"], pair), pair)).toEqual({
      ci: { trunk: "main" },
      bot: { trunk: "main" },
    });
  });

  test("one default serves a Module that declares none", () => {
    const pair = [
      moduleWith("ci", { trunk: { type: "select", choices: ["main", "develop"] } }),
      moduleWith("bot", { trunk }),
    ];
    expect(completeAnswers({}, pair)).toEqual({ ci: { trunk: "main" }, bot: { trunk: "main" } });
  });
});

function trunkModule(name: string): string {
  return `export default {
  name: "${name}",
  version: "1.0.0",
  description: "Fixture Module with a trunk.",
  provides: ["${name}"],
  answers: { trunk: ${JSON.stringify(trunk)} },
};
`;
}

async function trunkRegistry(): Promise<string> {
  return builtRegistry(async (source) => {
    await Promise.all(
      ["alpha", "beta"].map(async (name) => {
        await mkdir(join(source, name), { recursive: true });
        await Bun.write(join(source, name, "module.ts"), trunkModule(name));
      }),
    );
  });
}

async function create(input: Record<string, unknown>) {
  const directory = join(await temporaryDirectory(), "app");
  const envelope = await runCommand(createCommand, commandContext, {
    directory,
    yes: true,
    install: false,
    git: false,
    ...input,
  });
  return { directory, envelope };
}

function add(directory: string, answer: string[] = []) {
  return runCommand(addCommand, commandContext, {
    modules: ["beta"],
    directory,
    answer,
    yes: true,
    install: false,
    allowDirty: true,
  });
}

async function lockedTrunks(directory: string): Promise<Record<string, unknown>> {
  const lockfile = parseLockfileJson(await readFile(join(directory, "aokit.lock.json"), "utf8"));
  return Object.fromEntries(
    Object.entries(lockfile.modules).map(([name, entry]) => [name, entry.answers.trunk]),
  );
}

describe("shared Answers through the commands", () => {
  test("create records the value for every Module and rejects a conflict", async () => {
    const registry = await trunkRegistry();
    const selection = { registry, modules: "alpha,beta" };
    const created = await create({ ...selection, answer: ["beta.trunk=develop"] });
    expect(created.envelope.ok).toBe(true);
    expect(await lockedTrunks(created.directory)).toEqual({ alpha: "develop", beta: "develop" });

    const rejected = await create({
      ...selection,
      answer: ["alpha.trunk=main", "beta.trunk=develop"],
    });
    expect(rejected.envelope).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });

  test("create --from applies an override to every Module that shares the key", async () => {
    const source = await create({ registry: await trunkRegistry(), modules: "alpha,beta" });
    const copy = await create({ from: source.directory, answer: ["alpha.trunk=develop"] });
    expect(copy.envelope.ok).toBe(true);
    expect(await lockedTrunks(copy.directory)).toEqual({ alpha: "develop", beta: "develop" });
  });

  test("add inherits the locked value and reports it in the reproduce command", async () => {
    const { directory } = await create({
      registry: await trunkRegistry(),
      modules: "alpha",
      answer: ["alpha.trunk=develop"],
    });
    const envelope = await add(directory);
    if (!envelope.ok) throw new Error(envelope.error.message);
    expect(await lockedTrunks(directory)).toEqual({ alpha: "develop", beta: "develop" });
    expect(addCommand.output.parse(envelope.data).reproduce).toContain(
      "--answer beta.trunk=develop",
    );
  });

  test("add rejects a value that differs from the locked one and writes nothing", async () => {
    const { directory } = await create({ registry: await trunkRegistry(), modules: "alpha" });
    const envelope = await add(directory, ["beta.trunk=develop"]);
    expect(envelope).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(await lockedTrunks(directory)).toEqual({ alpha: "main" });
  });
});
