import { describe, expect, test } from "bun:test";

import { buildSelection } from "./support/index.ts";

const skill = ".claude/skills/cut-release/SKILL.md";
const copy = ".agents/skills/cut-release/SKILL.md";

describe.each(["single", "monorepo"] as const)("codex (%s)", (layout) => {
  test("gives every skill a copy with the same bytes, owner and Ownership mode", async () => {
    const built = await buildSelection(["codex", "release-skills"], layout);
    if (!built.ok) throw new Error(built.error.message);
    expect(built.plan.vfs.read(copy)).toBe(built.plan.vfs.read(skill));
    expect(built.lockfile.files[copy]).toEqual(built.lockfile.files[skill]);
    expect(built.lockfile.files[copy]).toMatchObject({
      owners: ["release-skills"],
      mode: "managed",
    });
    expect(String(built.plan.vfs.read("AGENTS.md"))).toContain("## codex");
  });

  test("leaves no .agents/ when codex is not selected", async () => {
    const built = await buildSelection(["release-skills"], layout);
    if (!built.ok) throw new Error(built.error.message);
    expect(built.plan.vfs.paths().filter((path) => path.startsWith(".agents/"))).toEqual([]);
  });
});
