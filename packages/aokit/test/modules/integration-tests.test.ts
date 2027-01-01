import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import {
  assertDroppable,
  type DatabaseAdmin,
  readAdminUrl,
  redactPassword,
  type TemplateSource,
  testDatabaseName,
  urlOfDatabase,
  withClone,
} from "../../../../registry-src/integration-tests/files/support/database-clones.ts";
import { buildSelection } from "./support/index.ts";

const selection = ["integration-tests", "bun-test", "prisma", "postgres-compose"];
const packageSchema = z.object({ scripts: z.record(z.string(), z.string()) });
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function render(names: readonly string[], layout: "single" | "monorepo" = "single") {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(built.error.message);
  return built.plan.vfs;
}

/** An in-memory Postgres server: databases with their content, and locks owned by a session. */
class FakeServer {
  readonly databases = new Map<string, string>();
  readonly #lockOwners = new Map<string, symbol>();

  /** Opens a session; `end` releases its locks, as Postgres does when a process is killed. */
  connect(): DatabaseAdmin & { end(): void } {
    const session = Symbol("session");
    const take = (name: string): boolean => {
      const owner = this.#lockOwners.get(name) ?? session;
      if (owner === session) this.#lockOwners.set(name, session);
      return owner === session;
    };
    return {
      async lock(name) {
        // oxlint-disable-next-line no-await-in-loop -- polls until the other session unlocks
        while (!take(name)) await Bun.sleep(1);
      },
      tryLock: (name) => Promise.resolve(take(name)),
      unlock: (name) => {
        this.#lockOwners.delete(name);
        return Promise.resolve();
      },
      list: (prefix) =>
        Promise.resolve([...this.databases.keys()].filter((name) => name.startsWith(prefix))),
      create: (name, template) => {
        if (this.databases.has(name)) throw new Error(`${name} exists`);
        const content = template === undefined ? "" : this.databases.get(template);
        if (content === undefined) throw new Error(`${String(template)} does not exist`);
        this.databases.set(name, content);
        return Promise.resolve();
      },
      rename: (from, to) => {
        this.databases.set(to, this.databases.get(from) ?? "");
        this.databases.delete(from);
        return Promise.resolve();
      },
      drop: (name) => {
        assertDroppable(name);
        this.databases.delete(name);
        return Promise.resolve();
      },
      end: () => {
        for (const [name, owner] of this.#lockOwners) {
          if (owner === session) this.#lockOwners.delete(name);
        }
      },
    };
  }
}

const template = "aokit_test_template_shop_v1";

/** A Project whose migrations write `migrated`; `builds` counts how often they ran. */
function project(server: FakeServer, migrations = "v1") {
  const state = { builds: 0 };
  const source: TemplateSource = {
    project: "shop",
    migrations,
    migrate: async (name) => {
      state.builds += 1;
      await Bun.sleep(5);
      server.databases.set(name, "migrated");
    },
  };
  return { source, state };
}

describe("database names", () => {
  test("each worker and run has its own name", () => {
    expect(testDatabaseName("ab12", 1)).toBe("aokit_test_run_ab12_1");
    expect(testDatabaseName("ab12", "2_7")).toBe("aokit_test_run_ab12_2_7");
    expect(testDatabaseName("cd34", 1)).toBe("aokit_test_run_cd34_1");
  });

  test.each([["Run"], ['a"; drop database app; --'], ["a".repeat(60)]])(
    "a run id that Postgres would quote or cut is rejected (%s)",
    (runId) => {
      expect(() => testDatabaseName(runId, 1)).toThrow("is not a valid test database name");
    },
  );

  test("only generated databases are droppable", () => {
    expect(() => {
      assertDroppable("aokit_test_run_ab12_1");
      assertDroppable(template);
    }).not.toThrow();
    for (const name of ["app", "postgres", "", "my_aokit_test_run_a_1", 'aokit_test_run_a"b']) {
      expect(() => {
        assertDroppable(name);
      }).toThrow("Refusing to drop");
    }
  });
});

const readUrl = (url: string, extra: Record<string, string> = {}): URL =>
  readAdminUrl({ INTEGRATION_ADMIN_URL: url, ...extra });

describe("the admin URL", () => {
  test.each(["localhost", "LOCALHOST", "127.0.0.1", "[::1]"])("%s is local", (host) => {
    const url = readUrl(`postgresql://postgres:secret@${host}:5433/postgres?sslmode=disable`);
    expect(url.port).toBe("5433");
    expect(urlOfDatabase(url, "aokit_test_run_a_1")).toEndWith(
      ":5433/aokit_test_run_a_1?sslmode=disable",
    );
  });

  test.each([
    "postgresql://postgres:secret@db.example.com/postgres",
    "postgresql://postgres:secret@localhost.example.com/postgres",
    "postgresql://postgres:secret@127.0.0.1.example.com/postgres",
    "postgresql://postgres:secret@localhost,db.example.com/postgres",
    "postgresql://postgres:secret@localhost/postgres?host=db.example.com",
    "postgresql:///postgres?password=secret&host=db.example.com",
  ])("%s is refused unless it is explicitly allowed", (url) => {
    let message = "";
    try {
      readUrl(url);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("INTEGRATION_ALLOW_REMOTE=true");
    expect(message).not.toContain("secret");
    expect(() => readUrl(url, { INTEGRATION_ALLOW_REMOTE: "1" })).toThrow("not a local server");
    expect(readUrl(url, { INTEGRATION_ALLOW_REMOTE: "true" }).href).toBe(url);
  });

  test("a missing or invalid value is named without repeating it", () => {
    expect(() => readAdminUrl({})).toThrow("INTEGRATION_ADMIN_URL is not set");
    for (const url of ["mysql://root:secret@localhost/app", "postgresql://u:secret@[bad/app"]) {
      expect(() => readUrl(url)).toThrow(
        /^INTEGRATION_ADMIN_URL is not a valid postgresql:\/\/ URL\.$/,
      );
    }
  });

  test("the password is redacted as written and decoded", () => {
    const url = new URL("postgresql://u:a+b%40c@localhost/app?password=other");
    expect(redactPassword("raw a+b%40c, decoded a+b@c, query other", url)).toBe(
      "raw ***, decoded ***, query ***",
    );
    expect(redactPassword("nothing to hide", new URL("postgresql://localhost/app"))).toBe(
      "nothing to hide",
    );
  });
});

/** The message `promise` rejects with, or an empty string when it resolves. */
async function failureOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error) {
    return String(error);
  }
}

describe("withClone", () => {
  test("parallel workers get distinct migrated databases from one template build", async () => {
    const server = new FakeServer();
    const { source, state } = project(server);
    const names = [1, 2, 3].map((worker) => testDatabaseName("run1", worker));
    let running = 0;
    const everyoneRuns = Promise.withResolvers<undefined>();
    await Promise.all(
      names.map((name) =>
        withClone(server.connect(), source, name, async () => {
          running += 1;
          if (running === names.length) everyoneRuns.resolve(undefined);
          await everyoneRuns.promise;
          expect(server.databases.get(name)).toBe("migrated");
        }),
      ),
    );
    expect(running).toBe(3);
    expect(state.builds).toBe(1);
    expect([...server.databases.keys()]).toEqual([template]);
  });

  test("returns the result, and drops the database when the test fails", async () => {
    const server = new FakeServer();
    const { source } = project(server);
    const name = testDatabaseName("run1", 1);
    const session = server.connect();
    const result = await withClone(session, source, name, () => Promise.resolve(42));
    expect(result).toBe(42);
    const failing = withClone(session, source, name, () =>
      Promise.reject(new Error("test failed")),
    );
    expect(await failureOf(failing)).toBe("Error: test failed");
    expect([...server.databases.keys()]).toEqual([template]);
  });

  test("the next run drops what a killed process left, and nothing in use", async () => {
    const server = new FakeServer();
    const { source } = project(server);
    const [abandoned, inUse] = [testDatabaseName("dead", 1), testDatabaseName("live", 1)];
    server.databases.set("app", "data");
    for (const name of [abandoned, inUse]) {
      const admin = server.connect();
      // oxlint-disable-next-line no-await-in-loop -- the sessions start in order
      await admin.lock(name);
      server.databases.set(name, "migrated");
      if (name === abandoned) admin.end();
    }
    await withClone(server.connect(), source, testDatabaseName("next", 1), () => {
      expect(server.databases.has(abandoned)).toBe(false);
      return Promise.resolve();
    });
    expect([...server.databases.keys()].toSorted()).toEqual([inUse, template, "app"]);
  });

  test("a failed or killed build is never used as the template", async () => {
    const server = new FakeServer();
    const { source } = project(server);
    const broken = { ...source, migrate: () => Promise.reject(new Error("bad migration")) };
    const name = testDatabaseName("run1", 1);
    const session = server.connect();
    const failing = withClone(session, broken, name, () => Promise.resolve());
    expect(await failureOf(failing)).toBe("Error: bad migration");
    session.end();
    expect(server.databases.has(template)).toBe(false);
    await withClone(server.connect(), source, name, () => {
      expect(server.databases.get(name)).toBe("migrated");
      return Promise.resolve();
    });
    expect([...server.databases.keys()]).toEqual([template]);
  });

  test("new migrations replace the template of this Project only", async () => {
    const server = new FakeServer();
    server.databases.set(template, "old").set("aokit_test_template_other_v1", "other");
    const { source } = project(server, "v2");
    await withClone(server.connect(), source, testDatabaseName("run1", 1), () => Promise.resolve());
    expect([...server.databases.keys()].toSorted()).toEqual([
      "aokit_test_template_other_v1",
      "aokit_test_template_shop_v2",
    ]);
  });
});

test.each([
  ["single", "src/db", []],
  ["monorepo", "packages/db", []],
  ["single", "src/db", ["dotenvx"]],
] as const)(
  "integration-tests renders its helpers, example, script and variable (%s, %s, %j)",
  async (layout, dbPath, extra) => {
    const vfs = await render([...selection, ...extra], layout);
    const example = String(vfs.read("tests/database.integration.test.ts"));
    expect(example).toContain('from "./support/database-client"');
    expect(String(vfs.read("tests/support/database-client.ts"))).toContain(
      `from "../../${dbPath}/database-core"`,
    );
    expect(vfs.get("tests/support/database-client.ts")?.ownership).toBe("managed");
    expect(vfs.get("tests/database.integration.test.ts")?.ownership).toBe("seed");
    expect(vfs.get("tests/support/integration-database.ts")?.ownership).toBe("managed");
    expect(vfs.get("tests/support/database-clones.ts")?.ownership).toBe("managed");
    expect(String(vfs.read("tests/support/integration-database.ts"))).toContain(
      `join(projectRoot, "${dbPath}")`,
    );
    const { scripts } = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    const envRun = extra.length === 0 ? "" : "bun run env:run ";
    expect(scripts["test:integration"]).toBe(
      `${envRun}bun --config=bunfig.integration.toml test --parallel=4 --timeout 60000 .integration.test.`,
    );
    expect(scripts.test).toContain('--path-ignore-patterns "**/*.integration.test.ts"');
    expect(String(vfs.read("bunfig.integration.toml"))).not.toContain("coverage");
    expect(String(vfs.read(".env"))).toContain(
      "INTEGRATION_ADMIN_URL=postgresql://postgres:postgres@localhost:5432/postgres",
    );
  },
);

test("integration-tests appends its agents Region", async () => {
  const agents = String((await render(selection)).read("AGENTS.md"));
  expect(agents).toContain("aokit:begin integration-tests:agents");
  expect(agents).toContain("`bun run test:integration`");
});

test.each([
  ["prisma", "orm:prisma"],
  ["postgres-compose", "db:postgres"],
  ["bun-test", "test-runner:bun"],
])("integration-tests without %s fails naming %s", async (missing, capability) => {
  const built = await buildSelection(
    selection.filter((name) => name !== missing),
    "single",
  );
  expect(built.ok).toBe(false);
  if (!built.ok) expect(built.error.message).toContain(capability);
});

test("integration-tests does not accept vitest as the test runner", async () => {
  const built = await buildSelection(
    selection.map((name) => (name === "bun-test" ? "vitest" : name)),
    "single",
  );
  expect(built.ok).toBe(false);
  if (!built.ok) expect(built.error.message).toContain("test-runner:bun");
});

/** Calls the rendered `withTestDatabase` in a new process with the given admin URL. */
async function callWithTestDatabase(adminUrl: string) {
  const vfs = await render(selection);
  const directory = await mkdtemp(join(tmpdir(), "aokit-integration-tests-"));
  temporaryDirectories.push(directory);
  const support = ["integration-database.ts", "database-clones.ts"];
  await Promise.all(
    support.map((name) =>
      Bun.write(join(directory, "tests/support", name), String(vfs.read(`tests/support/${name}`))),
    ),
  );
  await Bun.write(
    join(directory, "call.ts"),
    `import { withTestDatabase } from "./tests/support/integration-database";
await withTestDatabase(async () => console.log("the test ran"));
`,
  );
  const child = Bun.spawn([process.execPath, "call.ts"], {
    cwd: directory,
    env: { ...process.env, INTEGRATION_ADMIN_URL: adminUrl, INTEGRATION_ALLOW_REMOTE: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { output: stdout + stderr, exitCode };
}

test("a missing Postgres names `bun run db:up` and never the password", async () => {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data: () => undefined },
  });
  const { port } = listener;
  listener.stop(true);
  const { output, exitCode } = await callWithTestDatabase(
    `postgresql://postgres:s3cret@127.0.0.1:${port}/postgres`,
  );
  expect(exitCode).not.toBe(0);
  expect(output).toContain(`Cannot reach Postgres at 127.0.0.1:${port}`);
  expect(output).toContain("bun run db:up");
  expect(output).not.toContain("s3cret");
  expect(output).not.toContain("the test ran");
});

test("withTestDatabase refuses a remote server before it connects", async () => {
  const { output, exitCode } = await callWithTestDatabase(
    "postgresql://postgres:s3cret@db.invalid/postgres",
  );
  expect(exitCode).not.toBe(0);
  expect(output).toContain("INTEGRATION_ADMIN_URL is not a local server");
  expect(output).not.toContain("s3cret");
});
