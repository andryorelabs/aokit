import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  checkPush,
  parseRefs,
  prePush,
  pushRules,
} from "../../../../registry-src/husky/files/scripts/pre-push.ts";

const script = join(import.meta.dir, "../../../../registry-src/husky/files/scripts/pre-push.ts");

const sha = "1111111111111111111111111111111111111111";
const zero = "0000000000000000000000000000000000000000";

function push(branch: string, localRef = "refs/heads/local"): string {
  return `${localRef} ${sha} refs/heads/${branch} ${zero}`;
}

function verdict(line: string, trunk = "develop") {
  return checkPush(parseRefs(line), pushRules(trunk));
}

describe("checkPush", () => {
  test.each([
    "feat/x",
    "fix/some-long-slug-2",
    "abc-12-fix-thing",
    "worktree-agent-ad05954707ed122ab",
    "spec/ABC-41",
    "spec/ABC-41-w2",
    "renovate/a/b",
  ])("accepts %s", (branch) => {
    expect(verdict(push(branch))).toEqual({ ok: true });
  });

  test.each(["develop", "main"])("refuses a push to %s", (branch) => {
    const result = verdict(push(branch));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(`pushing to ${branch}`);
  });

  test("refuses HEAD:<trunk>", () => {
    expect(verdict(push("develop", "HEAD")).ok).toBe(false);
    expect(verdict(push("main", "HEAD"), "main").ok).toBe(false);
  });

  test("refuses a later ref of the same push", () => {
    expect(verdict(`${push("feat/x")}\n${push("main")}\n`).ok).toBe(false);
  });

  test.each(["Bad_Name", "feature/x", "abc-12", "feat/", "spec/foo", "develop-2"])(
    "refuses %s and shows the accepted patterns",
    (branch) => {
      const result = verdict(push(branch));
      expect(result.ok).toBe(false);
      if (result.ok) return;
      for (const pattern of [
        "<type>/<kebab-slug>",
        "<key>-<n>-<slug>",
        "worktree-<slug>",
        "spec/<id>[-w<n>]",
        "renovate/*",
      ]) {
        expect(result.reason).toContain(pattern);
      }
    },
  );

  test("allows tag pushes and branch deletions", () => {
    expect(verdict(`refs/tags/v1 ${sha} refs/tags/Bad_Tag ${zero}`)).toEqual({ ok: true });
    expect(verdict(`(delete) ${zero} refs/heads/main ${sha}`)).toEqual({ ok: true });
    expect(verdict(`(delete) ${zero} refs/heads/develop ${sha}`)).toEqual({ ok: true });
  });
});

function project(scripts: Record<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), "aokit-pre-push-"));
  writeFileSync(join(directory, "package.json"), JSON.stringify({ scripts }));
  return directory;
}

async function runHook(directory: string, input: string, trunk: string | undefined = "develop") {
  const errors: string[] = [];
  const code = await prePush(trunk, input, {
    directory,
    writeError: (message) => errors.push(message),
  });
  const log = Bun.file(join(directory, "ran.txt"));
  const ran = (await log.exists()) ? (await log.text()).trim().split("\n") : [];
  return { code, errors: errors.join(""), ran };
}

describe("prePush", () => {
  const passing = {
    typecheck: "echo typecheck >> ran.txt",
    "format:check": "echo format >> ran.txt",
  };

  test("runs the typecheck, then the format check", async () => {
    const result = await runHook(project(passing), push("feat/x"));
    expect(result).toEqual({ code: 0, errors: "", ran: ["typecheck", "format"] });
  });

  test("stops at the first failing check", async () => {
    const directory = project({ ...passing, typecheck: "exit 3" });
    const result = await runHook(directory, push("feat/x"));
    expect(result.code).toBe(3);
    expect(result.ran).toEqual([]);
  });

  test("skips a check whose script does not exist", async () => {
    const directory = project({ "format:check": passing["format:check"] });
    const result = await runHook(directory, push("feat/x"));
    expect(result.code).toBe(0);
    expect(result.ran).toEqual(["format"]);
    expect((await runHook(project({}), push("feat/x"))).code).toBe(0);
  });

  test("refuses the trunk before any check runs", async () => {
    const result = await runHook(project(passing), push("develop"));
    expect(result.code).toBe(1);
    expect(result.errors).toContain("pushing to develop");
    expect(result.ran).toEqual([]);
  });

  test("runs no check for a tag push or a deletion", async () => {
    const input = `refs/tags/v1 ${sha} refs/tags/v1 ${zero}\n(delete) ${zero} refs/heads/x ${sha}\n`;
    const result = await runHook(project(passing), input);
    expect(result).toEqual({ code: 0, errors: "", ran: [] });
  });

  test("runs as a process that reads the refs from standard input", () => {
    const result = Bun.spawnSync(["bun", script, "develop"], {
      cwd: project(passing),
      stdin: new Blob([push("main")]),
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("pushing to main");
  });

  test("fails without a trunk argument and reports on standard error by default", async () => {
    expect(await prePush(undefined, "")).toBe(1);
    const result = Bun.spawnSync(["bun", script], { stdin: new Blob([""]), stderr: "pipe" });
    expect(result.stderr.toString()).toContain("usage");
  });
});

/** Why the source would stop being a self-contained script. */
function standaloneProblems(source: string): string[] {
  const specifiers = source.matchAll(
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/gu,
  );
  const foreign = [...specifiers]
    .map((match) => match[1] ?? "")
    .filter((specifier) => !specifier.startsWith("node:"));
  return source.toLowerCase().includes("husky") ? [...foreign, "husky"] : foreign;
}

describe("pre-push.ts stays standalone", () => {
  test("imports only node: modules and never names the hook manager", () => {
    expect(standaloneProblems(readFileSync(script, "utf8"))).toEqual([]);
  });

  test.each([
    'import { a } from "./a.ts";',
    'import type { Z } from "zod";',
    'import "zod";',
    'await import("../b.ts");',
    'require("pkg");',
    "// Husky",
  ])("would reject %s", (line) => {
    expect(standaloneProblems(line)).not.toEqual([]);
  });
});
