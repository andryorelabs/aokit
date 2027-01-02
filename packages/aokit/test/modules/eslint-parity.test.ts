import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  applyAccepted,
  diffFindings,
  normalizeOxlintRule,
  parseAccepted,
} from "../../../../registry-src/eslint/files/scripts/parity/diff.ts";
import {
  main,
  parityLint,
  spawnCommand,
} from "../../../../registry-src/eslint/files/scripts/parity/parity-lint.ts";

const finding = (line: number, rule = "unicorn/no-null", file = "src/a.ts") => ({
  file,
  line,
  rule,
});

describe("diffFindings", () => {
  test("splits common and one-sided findings, ignoring duplicates", () => {
    const diff = diffFindings(
      [finding(1), finding(1), finding(20)],
      [finding(1), finding(40, "jsdoc/empty-tags")],
    );
    expect(diff).toEqual({
      common: [finding(1)],
      eslintOnly: [finding(20)],
      oxlintOnly: [finding(40, "jsdoc/empty-tags")],
      relocated: [],
    });
  });

  test("pairs a finding moved by up to 3 lines with the nearest one, once", () => {
    const diff = diffFindings([finding(10), finding(11)], [finding(13), finding(30)]);
    expect(diff.relocated).toEqual([{ eslint: finding(10), oxlint: finding(13) }]);
    expect(diff.eslintOnly).toEqual([finding(11)]);
    expect(diff.oxlintOnly).toEqual([finding(30)]);
  });

  test("prefers the closest of two candidates", () => {
    const diff = diffFindings([finding(10)], [finding(13), finding(11)]);
    expect(diff.relocated).toEqual([{ eslint: finding(10), oxlint: finding(11) }]);
  });

  test("does not pair 4 lines apart, another rule or another file", () => {
    const diff = diffFindings(
      [finding(1), finding(50), finding(80)],
      [finding(5), finding(50, "jsdoc/empty-tags"), finding(80, "unicorn/no-null", "src/b.ts")],
    );
    expect(diff.relocated).toEqual([]);
    expect(diff.common).toEqual([]);
  });
});

test("diffFindings orders findings of one line by rule", () => {
  const diff = diffFindings([finding(1, "b"), finding(1, "a")], []);
  expect(diff.eslintOnly).toEqual([finding(1, "a"), finding(1, "b")]);
});

describe("applyAccepted", () => {
  const diff = diffFindings([finding(1), finding(20)], [finding(40)]);

  test("explains findings from either linter and leaves the rest", () => {
    const result = applyAccepted(diff, [
      { file: "src/a.ts", line: 40, rule: "unicorn/no-null", reason: "known gap" },
    ]);
    expect(result.explained).toEqual([{ ...finding(40), linter: "oxlint", reason: "known gap" }]);
    expect(result.unexplained).toEqual([
      { ...finding(1), linter: "eslint" },
      { ...finding(20), linter: "eslint" },
    ]);
    expect(result.stale).toEqual([]);
  });

  test("an entry without a line covers the whole file", () => {
    const result = applyAccepted(diff, [
      { file: "src/a.ts", rule: "unicorn/no-null", reason: "known gap" },
    ]);
    expect(result.unexplained).toEqual([]);
  });

  test("reports an entry that matches nothing as stale", () => {
    const entry = { file: "src/a.ts", line: 99, rule: "unicorn/no-null", reason: "gone" };
    expect(applyAccepted(diff, [entry]).stale).toEqual([entry]);
  });
});

describe("parseAccepted", () => {
  test("reads entries", () => {
    const entries = [{ file: "a.ts", line: 2, rule: "x", reason: "why" }];
    expect(parseAccepted(JSON.stringify(entries))).toEqual(entries);
  });

  test.each([
    ["{}"],
    ['[{"file":"a.ts","rule":"x","reason":"  "}]'],
    ['[{"file":"a.ts","rule":"x"}]'],
    ['[{"file":"a.ts","reason":"why"}]'],
    ['[{"file":"a.ts","rule":"x","reason":"why","line":"2"}]'],
  ])("rejects %s", (text) => {
    expect(() => parseAccepted(text)).toThrow("accepted.json");
  });
});

test.each([
  ["typescript-eslint(no-explicit-any)", "@typescript-eslint/no-explicit-any"],
  ["typescript(no-explicit-any)", "@typescript-eslint/no-explicit-any"],
  ["typescript-js/prefer-optional-chain", "@typescript-eslint/prefer-optional-chain"],
  ["eslint(no-unused-vars)", "@typescript-eslint/no-unused-vars"],
  ["no-unused-vars", "@typescript-eslint/no-unused-vars"],
  ["eslint/no-var", "no-var"],
  ["react/rules-of-hooks", "react-hooks/rules-of-hooks"],
  ["react(jsx-key)", "react/jsx-key"],
  ["react-hooks-js/purity", "react-hooks/purity"],
  ["jsx-a11y-js(no-redundant-roles)", "jsx-a11y/no-redundant-roles"],
  ["next(no-img-element)", "@next/next/no-img-element"],
  [
    "next-js/no-location-assign-relative-destination",
    "@next/next/no-location-assign-relative-destination",
  ],
  ["unicorn-js(no-null)", "unicorn/no-null"],
  ["local(no-unused-enable)", "@eslint-community/eslint-comments/no-unused-enable"],
  ["jsdoc(empty-tags)", "jsdoc/empty-tags"],
])("maps the Oxlint rule %s to %s", (oxlint, eslint) => {
  expect(normalizeOxlintRule(oxlint)).toBe(eslint);
});

const temporary: string[] = [];

afterAll(async () => {
  await Promise.all(temporary.map((directory) => rm(directory, { recursive: true, force: true })));
});

interface Fake {
  readonly accepted?: unknown;
  readonly eslint?: { exitCode: number; stdout?: string; messages?: unknown[] };
  readonly listing?: number;
  readonly oxlint?: { exitCode: number; stdout?: string; diagnostics?: unknown[] };
}

const eslintMessage = (line: number, ruleId: string | null, message = "") => ({
  line,
  ruleId,
  message,
});

const oxlintDiagnostic = (line: number, code: string | null, filename = "a.ts", message = "") => ({
  code,
  filename,
  message,
  labels: [{ span: { line } }],
});

const answer = (exitCode: number, stdout: string) =>
  Promise.resolve({ exitCode, stdout, stderr: "boom" });

async function run(fake: Fake) {
  const root = await mkdtemp(join(tmpdir(), "aokit-parity-"));
  temporary.push(root);
  await mkdir(join(root, "parity"));
  await writeFile(join(root, "parity", "accepted.json"), JSON.stringify(fake.accepted ?? []));
  await writeFile(
    join(root, ".oxlintrc.json"),
    JSON.stringify({ overrides: [{ rules: { "local/require-description": "error" } }] }),
  );
  const eslintReport = ["a.ts", "page.astro", "eslint-only.mjs"].map((file) => ({
    filePath: join(root, file),
    messages:
      file === "a.ts" ? (fake.eslint?.messages ?? []) : [eslintMessage(1, "unicorn/no-null")],
  }));
  return parityLint({
    root,
    oxlintConfig: ".oxlintrc.json",
    run: (argv) => {
      const isEslint = argv[0]?.endsWith("eslint") === true;
      if (argv.includes("--debug=files")) return answer(fake.listing ?? 0, "a.ts\npage.astro\n");
      if (isEslint && argv.includes("--print-config")) {
        const rules = {
          "unicorn/no-null": [2],
          "@eslint-community/eslint-comments/require-description": [2],
          "jsdoc/require-jsdoc": [1],
          "no-undef": [0],
        };
        return answer(0, JSON.stringify({ rules }));
      }
      if (argv.includes("--print-config")) {
        return answer(
          0,
          JSON.stringify({ rules: { "unicorn/no-null": "deny", "no-eval": "deny" } }),
        );
      }
      if (isEslint) {
        return answer(
          fake.eslint?.exitCode ?? 1,
          fake.eslint?.stdout ?? JSON.stringify(eslintReport),
        );
      }
      return answer(
        fake.oxlint?.exitCode ?? 1,
        fake.oxlint?.stdout ?? JSON.stringify({ diagnostics: fake.oxlint?.diagnostics ?? [] }),
      );
    },
  });
}

describe("parityLint", () => {
  test("passes on matching findings, skipping .astro files and one-sided rules", async () => {
    const outcome = await run({
      eslint: {
        exitCode: 1,
        messages: [
          eslintMessage(2, "unicorn/no-null"),
          eslintMessage(3, "jsdoc/require-jsdoc"),
          eslintMessage(5, null, "File ignored"),
          eslintMessage(4, null, "Unused eslint-disable directive (no problems)"),
        ],
      },
      oxlint: {
        exitCode: 1,
        diagnostics: [
          oxlintDiagnostic(2, "unicorn(no-null)"),
          oxlintDiagnostic(9, "eslint(no-eval)"),
          oxlintDiagnostic(4, null, "a.ts", "Unused eslint-disable directive (no problems)"),
        ],
      },
    });
    expect(outcome.output).toContain(
      "Compared 2 rules on 1 files; skipped 2 rules enabled in only one linter.",
    );
    expect(outcome.output).toContain("2 common");
    expect(outcome.exitCode).toBe(0);
  });

  test("fails on an unexplained difference with its file, line and rule", async () => {
    const outcome = await run({
      oxlint: { exitCode: 1, diagnostics: [oxlintDiagnostic(7, "local(require-description)")] },
    });
    expect(outcome.output).toContain(
      "only oxlint: a.ts:7 @eslint-community/eslint-comments/require-description",
    );
    expect(outcome.exitCode).toBe(1);
  });

  test.each(["disable", "enable"])("compares unused %s directives under one name", async (kind) => {
    const message = `Unused eslint-${kind} directive (no problems)`;
    const matching = await run({
      eslint: { exitCode: 1, messages: [eslintMessage(6, null, message)] },
      oxlint: { exitCode: 1, diagnostics: [oxlintDiagnostic(6, null, "a.ts", message)] },
    });
    expect(matching.output).toContain("1 common");
    expect(matching.exitCode).toBe(0);

    const oneSided = await run({
      oxlint: { exitCode: 1, diagnostics: [oxlintDiagnostic(6, null, "a.ts", message)] },
    });
    expect(oneSided.output).toContain(`only oxlint: a.ts:6 unused-${kind}-directive`);
    expect(oneSided.exitCode).toBe(1);
  });

  test("fails on a stale accepted entry", async () => {
    const outcome = await run({
      accepted: [{ file: "a.ts", line: 5, rule: "unicorn/no-null", reason: "gone" }],
    });
    expect(outcome.output).toContain("stale accepted entry: a.ts:5 unicorn/no-null");
    expect(outcome.exitCode).toBe(1);
  });

  test.each([
    ["a file listing failure", { listing: 2 }, "could not list its files"],
    ["a blank reason", { accepted: [{ file: "a.ts", rule: "x", reason: "" }] }, "reason"],
    ["an ESLint crash", { eslint: { exitCode: 2, stdout: "" } }, "ESLint exited with code 2"],
    [
      "ESLint output that is not JSON",
      { eslint: { exitCode: 1, stdout: "Oops" } },
      "ESLint did not print JSON",
    ],
    [
      "a file ESLint cannot parse",
      { eslint: { exitCode: 1, messages: [{ fatal: true, message: "Parsing error" }] } },
      "Parsing error",
    ],
    [
      "an Oxlint crash",
      { oxlint: { exitCode: 1, stdout: "Failed to parse config" } },
      "Oxlint did not print JSON",
    ],
    [
      "a file Oxlint cannot parse",
      {
        oxlint: {
          exitCode: 1,
          diagnostics: [oxlintDiagnostic(1, null, "a.ts", "Unexpected token")],
        },
      },
      "Unexpected token",
    ],
  ])("reports %s as an error, not as zero findings", async (_name, fake, reason) => {
    const outcome = await run(fake);
    expect(outcome.output).toContain(reason);
    expect(outcome.output).not.toContain("Compared");
    expect(outcome.exitCode).toBe(2);
  });
});

test("spawnCommand collects the exit code and both streams", async () => {
  const result = await spawnCommand([
    process.execPath,
    "-e",
    "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)",
  ]);
  expect(result).toEqual({ exitCode: 3, stdout: "out", stderr: "err" });
});

test("main prints why a project cannot be compared and returns 2", async () => {
  const root = await mkdtemp(join(tmpdir(), "aokit-parity-"));
  temporary.push(root);
  const log = spyOn(console, "log").mockImplementation(() => undefined);
  try {
    expect(await main(root)).toBe(2);
    expect(log.mock.calls.join("")).toContain("accepted.json");
  } finally {
    log.mockRestore();
  }
});
