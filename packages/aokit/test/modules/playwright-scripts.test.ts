import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  reportFlaky,
  summarizeFlaky,
} from "../../../../registry-src/playwright/files/scripts/e2e/flaky-summary.ts";
import {
  findQuarantineProblems,
  lintQuarantine,
  parseQuarantineTag,
} from "../../../../registry-src/playwright/files/scripts/e2e/lint-quarantine.ts";

const lastDay = new Date("2027-03-10T23:59:59.999Z");
const dayAfter = new Date("2027-03-11T00:00:00.000Z");

test("a tag passes on its expiry date and fails the day after, in UTC", () => {
  const source = `test("pays", { tag: "@quarantine:AO-1:2027-03-10" }, async () => {});`;
  expect(findQuarantineProblems(source, lastDay)).toEqual([]);
  expect(findQuarantineProblems(source, dayAfter)).toEqual([
    { title: "pays", message: "@quarantine:AO-1:2027-03-10 expired on 2027-03-10" },
  ]);
});

test("a well-formed tag parses into its ticket and expiry date", () => {
  expect(parseQuarantineTag("@quarantine:AO-1:2027-03-10")).toEqual({
    ok: true,
    ticket: "AO-1",
    expires: "2027-03-10",
  });
});

test.each([
  ["@quarantine", "has no ticket"],
  ["@quarantine::2027-03-10", "has no ticket"],
  ["@quarantine:2027-03-10", "has no ticket"],
  ["@quarantine:AO-1", "has an invalid date"],
  ["@quarantine:AO-1:soon", "has an invalid date"],
  ["@quarantine:AO-1:2027-3-1", "has an invalid date"],
  ["@quarantine:AO-1:2027-03-10:extra", "has an invalid date"],
  ["@quarantine:AO-1:2027-02-30", "has an impossible date"],
  ["@quarantine:AO-1:2027-13-01", "has an impossible date"],
])("%s %s", (tag, complaint) => {
  const source = `test("pays", { tag: "${tag}" }, async () => {});`;
  const [problem, ...others] = findQuarantineProblems(source, lastDay);
  expect(others).toEqual([]);
  expect(problem?.title).toBe("pays");
  expect(problem?.message).toStartWith(`${tag} ${complaint}`);
});

test.each(["@Quarantine:AO-1:2027-03-10", "@quarantined:AO-1:2027-03-10", "@quarantine-AO-1"])(
  "%s is skipped by the run, so it is reported",
  (tag) => {
    const source = `test("pays", { tag: "${tag}" }, async () => {});`;
    const messages = findQuarantineProblems(source, lastDay).map(({ message }) => message);
    expect(messages.join("")).toStartWith(`${tag} is misspelled`);
    expect(messages).toHaveLength(1);
  },
);

const expired = "@quarantine:AO-1:2000-01-01";

test.each([
  ["a test title", `test("pays ${expired}", async () => {});`, `pays ${expired}`],
  ["a tag list", `test("pays", { tag: ["@slow", "${expired}"] }, async () => {});`, "pays"],
  ["a suite", `test.describe("checkout", { tag: "${expired}" }, () => {});`, "checkout"],
  ["a suite title", `test.describe("checkout ${expired}", () => {});`, `checkout ${expired}`],
  [
    "a test after a regular expression with a quote",
    `test("a", async ({ page }) => { page.getByText(/don't ("/u); });
     test("pays", { tag: "${expired}" }, async () => {});`,
    "pays",
  ],
])("a tag in %s is checked", (_, source, title) => {
  expect(findQuarantineProblems(source, lastDay).map((problem) => problem.title)).toEqual([title]);
});

test("comments and strings that are not tags are ignored", () => {
  const source = `
    // test("old", { tag: "${expired}" }, () => {});
    /* test("${expired}", () => {}); */
    test("shows the text", async ({ page }) => {
      await page.getByText("@quarantine").click();
      const ratio = 4 / 2;
    });
  `;
  expect(findQuarantineProblems(source, lastDay)).toEqual([]);
});

async function withProject(
  files: Record<string, string>,
  run: (directory: string) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "aokit-playwright-scripts-"));
  try {
    await Promise.all(
      Object.entries(files).map(([path, content]) => Bun.write(join(directory, path), content)),
    );
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("lint:quarantine names the file and test of each problem and fails", async () => {
  const files = {
    "e2e/pay.e2e.ts": `test("pays", { tag: "${expired}" }, async () => {});`,
    "e2e/ok.e2e.ts": `test("works", async () => {});`,
  };
  await withProject(files, async (directory) => {
    let errors = "";
    const code = await lintQuarantine(directory, lastDay, {
      write: (message) => {
        errors += message;
      },
    });
    expect(code).toBe(1);
    expect(errors).toBe(`${join("e2e", "pay.e2e.ts")}: "pays": ${expired} expired on 2000-01-01\n`);
  });
});

test("lint:quarantine passes a Project without problems", async () => {
  await withProject({ "e2e/ok.e2e.ts": `test("works", () => {});` }, async (directory) => {
    const errors: string[] = [];
    const code = await lintQuarantine(directory, lastDay, {
      write: (message) => errors.push(message),
    });
    expect({ code, errors }).toEqual({ code: 0, errors: [] });
  });
});

function spec(title: string, status: string, file = "pay.e2e.ts") {
  return { title, file, line: 7, tests: [{ status, projectName: "chromium" }] };
}

const flakyReport = {
  suites: [
    {
      title: "pay.e2e.ts",
      specs: [spec("pays", "flaky"), spec("refunds", "expected")],
      suites: [{ title: "cart", specs: [spec("adds | removes", "flaky")] }],
    },
  ],
};

test("the summary lists the flaky tests of nested suites", () => {
  const summary = summarizeFlaky(flakyReport);
  expect(summary).toContain("2 flaky tests");
  expect(summary).toContain("- `pay.e2e.ts:7` pays (chromium)");
  expect(summary).toContain("- `pay.e2e.ts:7` adds | removes (chromium)");
  expect(summary).not.toContain("refunds");
});

test("the summary says when nothing was flaky", () => {
  expect(summarizeFlaky({ suites: [] })).toContain("No flaky tests.");
});

async function runReport(files: Record<string, string>, onGitHub: boolean) {
  let printed = "";
  let jobSummary = "";
  await withProject(files, async (directory) => {
    const summaryFile = join(directory, "job-summary.md");
    await reportFlaky(directory, onGitHub ? summaryFile : undefined, {
      write: (message) => {
        printed += message;
      },
    });
    const file = Bun.file(summaryFile);
    if (await file.exists()) jobSummary = await file.text();
  });
  return { printed, jobSummary };
}

const results = "test-results/results.json";

test("e2e:flaky writes to the job summary on GitHub and prints elsewhere", async () => {
  const files = { [results]: JSON.stringify(flakyReport) };
  const onGitHub = await runReport(files, true);
  expect(onGitHub.jobSummary).toContain("2 flaky tests");
  expect(onGitHub.printed).toBe("");
  const local = await runReport(files, false);
  expect(local.printed).toContain("2 flaky tests");
});

test("e2e:flaky succeeds without a results file", async () => {
  const { printed } = await runReport({}, false);
  expect(printed).toContain(`No results file at ${results}`);
});

test("e2e:flaky fails when the results cannot be read", async () => {
  const failure = await runReport({ [`${results}/nested`]: "" }, false).then(() => "", String);
  expect(failure).toContain("EISDIR");
});

test.each([
  ["flaky tests", { [results]: JSON.stringify(flakyReport) }],
  ["no flaky tests", { [results]: `{ "suites": [] }` }],
  ["no results file", {}],
])("the e2e:flaky entry exits 0 with %s", async (_, files) => {
  await withProject(files, async (directory) => {
    const entry = join(
      import.meta.dir,
      "../../../../registry-src/playwright/files/scripts/e2e/flaky-summary.ts",
    );
    const child = Bun.spawn([process.execPath, "--no-env-file", entry], {
      cwd: directory,
      env: { PATH: process.env.PATH ?? "" },
      stdout: "ignore",
      stderr: "inherit",
    });
    expect(await child.exited).toBe(0);
  });
});
