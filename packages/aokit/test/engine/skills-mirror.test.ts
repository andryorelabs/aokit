import { describe, expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import {
  type EngineContext,
  type EngineModule,
  EngineError,
  Vfs,
  buildPlan,
} from "../../src/engine/index.ts";
import { mirrorSkills } from "../../src/engine/skills-mirror.ts";

const context: EngineContext = { now: new Date(0), random: () => 0.5, env: {} };
const codex: ReadonlySet<string> = new Set(["agent:codex"]);
const source = ".claude/skills/demo/SKILL.md";
const mirror = ".agents/skills/demo/SKILL.md";

function skillTree(): Vfs {
  const vfs = Vfs.empty();
  vfs.write(source, "skill body\n", { ownership: "seed", mode: "755" });
  vfs.write(".claude/settings.json", "{}\n");
  return vfs;
}

function fixture(name: string, manifest: Record<string, unknown>): EngineModule {
  return {
    manifest: parseManifest({ name, version: "1.0.0", description: "Fixture.", ...manifest }),
    readFile: () => "skill body\n",
  };
}

const codexModule = fixture("codex", { provides: ["agent:codex"] });
const skillModule = fixture("demo", {
  files: [{ from: "SKILL.md", to: source, target: "root" }],
});

function build(modules: readonly EngineModule[]) {
  return buildPlan({ modules, layout: "single", answers: {}, context });
}

describe("mirrorSkills", () => {
  test("copies every skill file with the same content, ownership and mode", () => {
    const vfs = skillTree();
    mirrorSkills(vfs, codex);
    expect(vfs.get(mirror)).toEqual(vfs.get(source));
    expect(vfs.paths().filter((path) => path.startsWith(".agents/"))).toEqual([mirror]);
  });

  test("writes nothing without agent:codex", () => {
    const vfs = skillTree();
    mirrorSkills(vfs, new Set());
    expect(vfs.paths().filter((path) => path.startsWith(".agents/"))).toEqual([]);
  });

  test("fails on a file already in the mirror directory", () => {
    const vfs = skillTree();
    vfs.write(".agents/skills/own/SKILL.md", "mine\n");
    expect(() => {
      mirrorSkills(vfs, codex);
    }).toThrow(EngineError);
  });
});

describe("buildPlan with codex", () => {
  test("mirrors a Module skill with the same owner", async () => {
    const plan = await build([codexModule, skillModule]);
    expect(plan.vfs.get(mirror)).toEqual(plan.vfs.get(source));
    const owners = (path: string) =>
      plan.changes.find((change) => change.path === path)?.provenance.map((entry) => entry.module);
    expect(owners(mirror)).toEqual(["demo"]);
    expect(owners(mirror)).toEqual(owners(source));
  });

  test("has no .agents/ without codex", async () => {
    const plan = await build([skillModule]);
    expect(plan.vfs.paths().filter((path) => path.startsWith(".agents/"))).toEqual([]);
  });

  const direct = fixture("intruder", {
    files: [{ from: "SKILL.md", to: ".agents/skills/own/SKILL.md", target: "root" }],
  });

  test("rejects a Module that writes to .agents/skills/ and names it", async () => {
    const failure = await build([codexModule, direct]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EngineError);
    expect(failure).toMatchObject({ code: "engine.path-collision", modules: ["intruder"] });
  });

  test("lets a Module write to .agents/skills/ when the mirror is inactive", async () => {
    const plan = await build([direct]);
    expect(plan.vfs.has(".agents/skills/own/SKILL.md")).toBe(true);
  });

  test("replaces the copies an earlier build left in the base", async () => {
    const first = await build([codexModule, skillModule]);
    const again = await buildPlan({
      modules: [codexModule, skillModule],
      layout: "single",
      answers: {},
      context,
      base: first.vfs,
    });
    expect(again.hash).toBe(first.hash);
  });
});
