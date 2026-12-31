import { describe, expect, test } from "bun:test";

import { createMerger } from "../../src/merger/index.ts";

const merger = createMerger();
const moduleItem = { hooks: [{ command: "module" }] };
const ownerItem = { hooks: [{ command: "owner" }] };
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Merges a Render that no longer has the `Stop` array into the owner's version of it. */
function dropStop(userStop: readonly unknown[]) {
  return merger.merge({
    path: ".claude/settings.json",
    base: json({ hooks: { PreToolUse: [], Stop: [moduleItem] } }),
    user: json({ hooks: { PreToolUse: [], Stop: userStop } }),
    next: json({ hooks: { PreToolUse: [] } }),
  });
}

describe("an array the Render drops", () => {
  test.each([
    ["before", [ownerItem, moduleItem]],
    ["after", [moduleItem, ownerItem]],
  ])("keeps the items the owner added %s and removes the Module's", async (_, stop) => {
    const result = await dropStop(stop);
    expect(result.conflict).toBe(false);
    expect(JSON.parse(String(result.content))).toEqual({
      hooks: { PreToolUse: [], Stop: [ownerItem] },
    });
  });

  test("stays a Conflict when the owner edited a Module item", async () => {
    const result = await dropStop([{ hooks: [{ command: "module --fast" }] }, ownerItem]);
    expect(result.conflict).toBe(true);
  });
});
