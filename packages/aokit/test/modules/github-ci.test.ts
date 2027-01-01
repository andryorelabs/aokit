import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  lintDocs,
  lycheeArgs,
  processTools,
} from "../../../../registry-src/github-ci/files/scripts/lint-docs.ts";
import {
  type Layer,
  planLayers,
  planOutputs,
  writePlan,
} from "../../../../registry-src/github-ci/files/scripts/plan-layers.ts";
import type { LayoutName } from "../../src/engine/layout.ts";
import type { AnswerMap } from "../../src/project/answers.ts";
import { buildSelection } from "./support/index.ts";

const workflowNames = [
  "ci",
  "codeql",
  "labels",
  "lint-docs",
  "lint-pr",
  "lint-workflows",
  "scorecard",
];

const seededPaths = [
  ".github/labels.yml",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/ISSUE_TEMPLATE/config.yml",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
];

/** The `name:` of every job, per workflow, in the order the workflow declares them. */
const jobNames: Record<string, string[]> = {
  ci: [
    "plan",
    "check",
    "Commitlint",
    "Integration tests",
    "Browser tests",
    "E2E tests",
    "Database drift",
    "CI passed",
  ],
  codeql: ["analyze (${{ matrix.language }})"],
  labels: ["Sync labels"],
  "lint-docs": ["Check markdown links"],
  "lint-pr": ["Validate PR title"],
  "lint-workflows": ["actionlint + zizmor"],
  scorecard: ["scorecard analysis"],
};

const perRunGroupKey = "${{ github.event.pull_request.number || github.sha }}";
const cancelOnPullRequestOnly = "${{ github.event_name == 'pull_request' }}";
const shaPinnedUses = /^\s*(?:- )?uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

const sourceWorkflows = join(import.meta.dir, "../../../../registry-src/github-ci/files/workflows");

function sourceWorkflow(name: string): string {
  return readFileSync(join(sourceWorkflows, `${name}.yml`), "utf8");
}

async function renderWorkflows(
  answers: AnswerMap = {},
  layout: LayoutName = "single",
): Promise<Record<string, string>> {
  const built = await buildSelection(["github-ci"], layout, answers);
  if (!built.ok) throw new Error(built.error.message);
  return Object.fromEntries(
    workflowNames.map((name) => [
      name,
      String(built.plan.vfs.read(`.github/workflows/${name}.yml`)),
    ]),
  );
}

/** The source of a workflow with the directory the Layout gives the web Target. */
function expectedWorkflow(name: string, webDirectory: string): string {
  return sourceWorkflow(name).replaceAll("{{target:web}}", webDirectory);
}

async function renderCi(): Promise<unknown> {
  return Bun.YAML.parse((await renderWorkflows()).ci ?? "");
}

function ciJob(workflow: unknown, job: string): unknown {
  return field(field(workflow, "jobs"), job);
}

/** The `run:` of every step of a job, in order. */
function listRuns(workflow: unknown, job: string): unknown[] {
  return listSteps(workflow, job).flatMap((step) => field(step, "run") ?? []);
}

/** The script each layer runs. */
const layerScripts: Readonly<Record<Layer, string>> = {
  integration: "test:integration",
  browser: "test:browser",
  e2e: "test:e2e",
  drift: "db:drift",
};

const layers = ["integration", "browser", "e2e", "drift"] as const satisfies readonly Layer[];

const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "aokit-github-ci-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterAll(() => {
  for (const directory of temporaryDirectories) rmSync(directory, { recursive: true, force: true });
});

function listSteps(workflow: unknown, job: string): unknown[] {
  const steps = field(field(field(workflow, "jobs"), job), "steps");
  return Array.isArray(steps) ? steps : [];
}

describe("github-ci", () => {
  test.each(["single", "monorepo"] as const)(
    "writes the workflow set, templates and the agents Region (%s)",
    async (layout) => {
      const built = await buildSelection(["github-ci"], layout);
      if (!built.ok) throw new Error(built.error.message);
      const paths = built.plan.vfs.paths();
      const workflows = paths
        .filter((path) => path.startsWith(".github/workflows/"))
        .map((path) => path.slice(".github/workflows/".length, -".yml".length))
        .toSorted();
      expect(workflows).toEqual(workflowNames);
      for (const path of seededPaths) expect(paths).toContain(path);
      const agents = String(built.plan.vfs.read("AGENTS.md"));
      expect(agents).toContain("## github-ci");
      expect(agents).toContain("`bun run lint:docs`");
      expect(agents).toContain('"CI passed"');
    },
  );

  test("names every job as the standard rulesets expect", async () => {
    const workflows = await renderWorkflows();
    const rendered = Object.fromEntries(
      workflowNames.map((name) => {
        const jobs = field(Bun.YAML.parse(workflows[name] ?? ""), "jobs");
        return [name, Object.values(isRecord(jobs) ? jobs : {}).map((job) => field(job, "name"))];
      }),
    );
    expect(rendered).toEqual(jobNames);
  });

  test("groups runs per pull request or commit and cancels only on a pull request", async () => {
    const workflows = await renderWorkflows();
    for (const name of workflowNames) {
      const concurrency = field(Bun.YAML.parse(workflows[name] ?? ""), "concurrency");
      expect(field(concurrency, "group")).toBe(`${name}-\${{ github.workflow }}-${perRunGroupKey}`);
      expect(field(concurrency, "cancel-in-progress")).toBe(
        name === "scorecard" ? false : cancelOnPullRequestOnly,
      );
    }
  });

  test("checks markdown links offline with lychee on pull requests and on demand", async () => {
    const workflow: unknown = Bun.YAML.parse((await renderWorkflows())["lint-docs"] ?? "");
    expect(Object.keys(field(workflow, "on") ?? {})).toEqual(["pull_request", "workflow_dispatch"]);
    const lychee = listSteps(workflow, "links").find((step) =>
      String(field(step, "uses")).startsWith("lycheeverse/lychee-action@"),
    );
    expect(field(field(lychee, "with"), "args")).toBe(
      "--offline --include-fragments=anchor-only --no-progress --exclude-path '(^|/)node_modules/' '**/*.md'",
    );
    expect(field(field(lychee, "with"), "fail")).toBe(true);
    expect(field(field(lychee, "with"), "failIfEmpty")).toBe(false);
  });

  test("lints the pull request's commits with lint:commits, only when the Project has it", async () => {
    const workflow = await renderCi();
    expect(field(ciJob(workflow, "commitlint"), "if")).toBe("github.event_name == 'pull_request'");
    const steps = listSteps(workflow, "commitlint");
    expect(field(steps[0], "with")).toEqual({
      ref: "${{ github.event.pull_request.head.sha }}",
      "fetch-depth": 0,
      filter: "blob:none",
      "persist-credentials": false,
    });
    const detect = steps.findIndex((step) => field(step, "id") === "script");
    expect(String(field(steps[detect], "run"))).toContain('"lint:commits"');
    const guarded = steps.slice(detect + 1);
    for (const step of guarded) {
      expect(field(step, "if")).toBe("steps.script.outputs.found == 'true'");
    }
    expect(field(guarded.at(-1), "run")).toBe("bun run lint:commits");
  });

  test("installs the Bun version package.json pins, and the latest when it pins none", async () => {
    const workflows = await renderWorkflows();
    const setups = workflowNames.flatMap((name) => {
      const jobs = field(Bun.YAML.parse(workflows[name] ?? ""), "jobs");
      return Object.keys(isRecord(jobs) ? jobs : {})
        .flatMap((job) => listSteps({ jobs }, job))
        .filter((step) => String(field(step, "uses")).startsWith("oven-sh/setup-bun@"));
    });
    expect(setups.length).toBe(7);
    for (const setup of setups)
      expect(field(setup, "with")).toEqual({ "bun-version-file": "package.json" });
  });

  test("pins every action by SHA", async () => {
    const workflows = await renderWorkflows();
    for (const name of workflowNames) {
      const lines = (workflows[name] ?? "").split("\n").filter((line) => line.includes("uses:"));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line).toMatch(shaPinnedUses);
    }
  });

  test("the check job installs, then runs `check` and `test`, each only when it exists", async () => {
    const workflow: unknown = Bun.YAML.parse((await renderWorkflows()).ci ?? "");
    const runs = listSteps(workflow, "check").flatMap((step) => {
      const run = field(step, "run");
      return run === undefined ? [] : [run];
    });
    expect(runs).toEqual([
      "bun install --frozen-lockfile",
      "bun run --if-present check",
      "bun run --if-present test",
    ]);
  });

  test.each([
    ["single", "."],
    ["monorepo", "apps/web"],
  ] as const)(
    "the default trunk changes only the web directory of a workflow source (%s)",
    async (layout, webDirectory) => {
      const workflows = await renderWorkflows({}, layout);
      for (const name of workflowNames) {
        expect(workflows[name]).toBe(expectedWorkflow(name, webDirectory));
      }
    },
  );

  test("trunk develop adds the branch to the four push workflows and changes nothing else", async () => {
    const workflows = await renderWorkflows({ "github-ci": { trunk: "develop" } });
    const onTrunk = new Set(["ci", "codeql", "labels", "lint-workflows"]);
    for (const name of workflowNames) {
      const source = expectedWorkflow(name, ".");
      expect(workflows[name]).toBe(
        onTrunk.has(name)
          ? source.replace("branches: [main]", "branches: [main, develop]")
          : source,
      );
    }
    const scorecard: unknown = Bun.YAML.parse(workflows.scorecard ?? "");
    expect(field(field(field(scorecard, "on"), "push"), "branches")).toEqual(["main"]);
    const ci: unknown = Bun.YAML.parse(workflows.ci ?? "");
    expect(field(field(field(ci, "on"), "push"), "branches")).toEqual(["main", "develop"]);
  });
});

describe("the plan job", () => {
  test("a layer exists when the Project has its script", () => {
    expect(planLayers({ check: "x", test: "x", "db:up": "x" })).toEqual({
      integration: false,
      browser: false,
      e2e: false,
      drift: false,
    });
    for (const layer of layers) {
      const plan = planLayers({ [layerScripts[layer]]: "x" });
      expect(layers.filter((name) => plan[name])).toEqual([layer]);
    }
  });

  test("writes one output per layer and one for the local database", () => {
    const manifest = JSON.stringify({ scripts: { "test:e2e": "x", "db:up": "x" } });
    expect(planOutputs(manifest)).toBe(
      "integration=false\nbrowser=false\ne2e=true\ndrift=false\ndatabase=true\n",
    );
    expect(planOutputs("{}")).toBe(
      "integration=false\nbrowser=false\ne2e=false\ndrift=false\ndatabase=false\n",
    );
  });

  test.each(["", "[]", '{"scripts":[]}'])("fails on the package.json %j", (manifest) => {
    expect(() => planOutputs(manifest)).toThrow();
  });

  test("writes the outputs to the step output file and the log", async () => {
    const directory = temporaryDirectory();
    const outputFile = join(directory, "output");
    writeFileSync(join(directory, "package.json"), '{"scripts":{"db:drift":"x"}}');
    writeFileSync(outputFile, "earlier=1\n");
    const logged: string[] = [];
    const log = { write: (message: string) => logged.push(message) };
    const plan = "integration=false\nbrowser=false\ne2e=false\ndrift=true\ndatabase=false\n";
    await writePlan(directory, outputFile, log);
    expect(readFileSync(outputFile, "utf8")).toBe(`earlier=1\n${plan}`);
    await writePlan(directory, undefined, log);
    expect(logged).toEqual([plan, plan]);
  });

  test("runs the script the Module writes and exposes its outputs", async () => {
    const workflow = await renderCi();
    const [run] = listRuns(workflow, "plan");
    const built = await buildSelection(["github-ci"], "single");
    if (!built.ok) throw new Error(built.error.message);
    expect(built.plan.vfs.has(String(run).replace("bun ", ""))).toBe(true);
    const outputs = ["integration", "browser", "e2e", "drift", "database"];
    expect(field(ciJob(workflow, "plan"), "outputs")).toEqual(
      Object.fromEntries(outputs.map((name) => [name, `\${{ steps.layers.outputs.${name} }}`])),
    );
  });
});

describe("the layer jobs", () => {
  test.each(layers)("%s runs its own script, only when the plan has it", async (layer) => {
    const workflow = await renderCi();
    const job = ciJob(workflow, layer);
    expect(field(job, "needs")).toBe("plan");
    expect(field(job, "if")).toBe(`needs.plan.outputs.${layer} == 'true'`);
    const runs = listRuns(workflow, layer);
    expect(runs[0]).toBe("bun install --frozen-lockfile");
    expect(runs).toContain(`bun run ${layerScripts[layer]}`);
  });

  test("the Postgres layers start the Project's own database first", async () => {
    const workflow = await renderCi();
    for (const layer of ["integration", "e2e", "drift"] as const) {
      const runs = listRuns(workflow, layer);
      const start = runs.indexOf("bun run --if-present db:up");
      expect(start).toBeGreaterThan(0);
      expect(start).toBeLessThan(runs.indexOf(`bun run ${layerScripts[layer]}`));
      expect(field(ciJob(workflow, layer), "services")).toBeUndefined();
    }
  });

  test("the Postgres layers use the URLs of the local database", async () => {
    const built = await buildSelection(
      ["github-ci", "bun-test", "prisma", "postgres-compose", "integration-tests"],
      "single",
    );
    if (!built.ok) throw new Error(built.error.message);
    const env = String(built.plan.vfs.read(".env"));
    const workflow = await renderCi();
    for (const layer of ["integration", "e2e", "drift"]) {
      for (const [key, value] of Object.entries(field(ciJob(workflow, layer), "env") ?? {})) {
        expect(env).toContain(`${key}=${String(value)}\n`);
      }
      expect(field(field(ciJob(workflow, layer), "env"), "DATABASE_URL")).toBeString();
    }
  });

  test("E2E uploads its report only on failure, then always writes the flaky summary", async () => {
    const steps = listSteps(await renderCi(), "e2e");
    const e2e = steps.findIndex((step) => field(step, "run") === "bun run test:e2e");
    const [upload, flaky, ...others] = steps.slice(e2e + 1);
    expect(others).toEqual([]);
    expect(String(field(upload, "uses"))).toStartWith("actions/upload-artifact@");
    expect(field(upload, "if")).toBe("failure()");
    expect(field(flaky, "run")).toBe("bun run --if-present e2e:flaky");
    expect(field(flaky, "if")).toBe("always()");
  });

  test("no job reads a secret or gets more than read access to the contents", async () => {
    const ci = (await renderWorkflows()).ci ?? "";
    expect(ci).not.toContain("secrets");
    expect(ci).not.toContain("github.token");
    const workflow: unknown = Bun.YAML.parse(ci);
    expect(field(workflow, "permissions")).toEqual({ contents: "read" });
    const jobs = field(workflow, "jobs");
    for (const job of Object.values(isRecord(jobs) ? jobs : {})) {
      expect(Object.keys(field(job, "permissions") ?? {})).toEqual([]);
    }
  });
});

describe.skipIf(process.platform === "win32")("the CI passed gate", () => {
  interface GateInput {
    readonly planned?: readonly Layer[];
    readonly event?: string;
    readonly results?: Readonly<Record<string, string>>;
    readonly planOutputs?: "missing";
  }

  /** Resolves the `env:` expressions of the gate as GitHub does, then runs its real shell step. */
  async function runGate(input: GateInput): Promise<number> {
    const workflow = await renderCi();
    const planned = new Set<string>(input.planned);
    const event = input.event ?? "pull_request";
    const resultOf = (job: string): string => {
      const given = input.results?.[job];
      if (given !== undefined) return given;
      const absent = layers.some((layer) => layer === job && !planned.has(layer));
      return absent || (job === "commitlint" && event !== "pull_request") ? "skipped" : "success";
    };
    const resolve = (expression: string): string => {
      const result = /^\$\{\{ needs\.([\w-]+)\.result \}\}$/.exec(expression)?.[1];
      if (result !== undefined) return resultOf(result);
      const output = /^\$\{\{ needs\.plan\.outputs\.(\w+) \}\}$/.exec(expression)?.[1];
      if (output !== undefined) {
        return input.planOutputs === "missing" ? "" : String(planned.has(output));
      }
      expect(expression).toBe("${{ github.event_name == 'pull_request' }}");
      return String(event === "pull_request");
    };
    const [step] = listSteps(workflow, "ci-passed");
    const env = Object.fromEntries(
      Object.entries(field(step, "env") ?? {}).map(([key, value]) => [key, resolve(String(value))]),
    );
    return Bun.spawnSync(["bash", "-e", "-c", String(field(step, "run"))], {
      env: { PATH: process.env.PATH, ...env },
    }).exitCode;
  }

  test("waits for every other job and always runs", async () => {
    const workflow = await renderCi();
    const jobs = field(workflow, "jobs");
    const others = Object.keys(isRecord(jobs) ? jobs : {}).filter((job) => job !== "ci-passed");
    expect(field(ciJob(workflow, "ci-passed"), "needs")).toEqual(others);
    expect(field(ciJob(workflow, "ci-passed"), "if")).toBe("always()");
  });

  test("passes without layers, on a pull request and on a push", async () => {
    expect(await runGate({})).toBe(0);
    expect(await runGate({ event: "push" })).toBe(0);
  });

  test("passes when every layer the Project has succeeds", async () => {
    expect(await runGate({ planned: layers })).toBe(0);
    expect(await runGate({ planned: ["drift"] })).toBe(0);
  });

  const badResults = ["failure", "cancelled", "skipped"];

  test.each(
    [...layers, "plan", "check", "commitlint"].flatMap((job) =>
      badResults.map((result) => [job, result] as const),
    ),
  )("fails when %s is %s", async (job, result) => {
    expect(await runGate({ planned: layers, results: { [job]: result } })).not.toBe(0);
  });

  test("fails when the plan fails and every layer is skipped", async () => {
    const skipped = Object.fromEntries(layers.map((layer) => [layer, "skipped"]));
    const results = { ...skipped, plan: "failure" };
    expect(await runGate({ planOutputs: "missing", results })).not.toBe(0);
  });

  test("fails when the plan succeeds without outputs", async () => {
    expect(await runGate({ planOutputs: "missing" })).not.toBe(0);
  });
});

/** A release archive that holds a `lychee` file in one top directory, as the real ones do. */
function packArchive(): Uint8Array {
  const directory = temporaryDirectory();
  mkdirSync(join(directory, "lychee-build"));
  writeFileSync(join(directory, "lychee-build", "lychee"), "the pinned lychee");
  const packed = Bun.spawnSync(["tar", "czf", "lychee.tar.gz", "lychee-build"], {
    cwd: directory,
  });
  expect(packed.exitCode).toBe(0);
  return readFileSync(join(directory, "lychee.tar.gz"));
}

function lintTools(download: () => Uint8Array, platform = "linux-x64") {
  const cacheDirectory = join(temporaryDirectory(), "cache");
  const downloads: string[] = [];
  const commands: (readonly string[])[] = [];
  return {
    downloads,
    commands,
    binary: join(cacheDirectory, "lychee"),
    tools: {
      platform,
      cacheDirectory,
      download: (url: string) => {
        downloads.push(url);
        return Promise.resolve(download());
      },
      run: (command: readonly string[]) => {
        commands.push(command);
        return Promise.resolve(2);
      },
    },
  };
}

function checksum(archive: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(archive).digest("hex");
}

/** The message a promise rejects with. */
async function rejectionOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a rejection");
}

describe("lint:docs", () => {
  test("passes lychee the arguments of the lint-docs workflow", async () => {
    const workflow: unknown = Bun.YAML.parse((await renderWorkflows())["lint-docs"] ?? "");
    const lychee = listSteps(workflow, "links").at(-1);
    const args = String(field(field(lychee, "with"), "args"));
    expect(args.split(" ").map((arg) => arg.replaceAll("'", ""))).toEqual([...lycheeArgs]);
  });

  test("a checksum mismatch stops before anything is unpacked or run", async () => {
    const { tools, commands, binary } = lintTools(packArchive);
    expect(await rejectionOf(lintDocs(tools))).toStartWith(
      "sha256 mismatch for lychee-x86_64-unknown-linux-gnu.tar.gz",
    );
    expect(commands).toEqual([]);
    expect(existsSync(binary)).toBe(false);
  });

  test("runs a verified lychee, returns its exit code and downloads it once", async () => {
    const archive = packArchive();
    const archives = { "linux-x64": { name: "lychee.tar.gz", sha256: checksum(archive) } };
    const { tools, commands, downloads, binary } = lintTools(() => archive);
    expect(await lintDocs(tools, archives)).toBe(2);
    expect(readFileSync(binary, "utf8")).toBe("the pinned lychee");
    expect(await lintDocs(tools, archives)).toBe(2);
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toStartWith("https://github.com/lycheeverse/lychee/releases/download/");
    expect(commands).toEqual([
      [binary, ...lycheeArgs],
      [binary, ...lycheeArgs],
    ]);
  });

  test("a verified archive that does not unpack fails and leaves no binary", async () => {
    const archive = new TextEncoder().encode("not an archive");
    const archives = { "linux-x64": { name: "lychee.tar.gz", sha256: checksum(archive) } };
    const { tools, commands, binary } = lintTools(() => archive);
    expect(await rejectionOf(lintDocs(tools, archives))).toStartWith(
      "Unpacking lychee.tar.gz failed",
    );
    expect(commands).toEqual([]);
    expect(existsSync(binary)).toBe(false);
  });

  test("names a platform without a pinned lychee", async () => {
    const { tools, downloads } = lintTools(packArchive, "win32-x64");
    expect(await rejectionOf(lintDocs(tools))).toStartWith("No pinned lychee for win32-x64");
    expect(downloads).toEqual([]);
  });

  test("the real tools download over HTTP, fail on an error status and return exit codes", async () => {
    using server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        new URL(request.url).pathname === "/lychee"
          ? new Response("archive")
          : new Response("gone", { status: 404 }),
    });
    const { platform, cacheDirectory, download, run } = processTools("project");
    expect(platform).toBe(`${process.platform}-${process.arch}`);
    expect(cacheDirectory).toStartWith(join("project", "node_modules", ".cache", "lychee"));
    expect(new TextDecoder().decode(await download(`${server.url.href}lychee`))).toBe("archive");
    expect(await rejectionOf(download(`${server.url.href}other`))).toEndWith("HTTP 404");
    expect(await run([process.execPath, "-e", "process.exit(3)"])).toBe(3);
  });

  test("the Module adds the script, and ci:local runs it", async () => {
    const built = await buildSelection(["github-ci", "bun-test"], "single");
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const scripts = field(JSON.parse(String(vfs.read("package.json"))), "scripts");
    const command = String(field(scripts, "lint:docs"));
    expect(vfs.has(command.replace("bun ", ""))).toBe(true);
    expect(String(field(scripts, "ci:local"))).toContain("bun run lint:docs");
  });
});
