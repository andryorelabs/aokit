import { existsSync } from "node:fs";
import { join } from "node:path";

import { SQL } from "bun";

import {
  assertDroppable,
  type DatabaseAdmin,
  readAdminUrl,
  redactPassword,
  testDatabaseName,
  urlOfDatabase,
  withClone,
} from "./database-clones";

const projectRoot = join(import.meta.dir, "..", "..");
const databaseDirectory = join(projectRoot, "{{target:db}}");
const runId = crypto.randomUUID().slice(0, 8);
let cloneCount = 0;

function shortHash(parts: readonly string[]): string {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 12);
}

async function hashMigrations(): Promise<string> {
  const directory = join(databaseDirectory, "prisma", "migrations");
  if (!existsSync(directory)) return shortHash([]);
  const paths = await Array.fromAsync(new Bun.Glob("**/*").scan(directory));
  const files = paths
    .toSorted()
    .map(async (path) => [path, await Bun.file(join(directory, path)).text()]);
  return shortHash((await Promise.all(files)).flat());
}

function explainFailure(error: unknown, adminUrl: URL): Error {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code.startsWith("ERR_POSTGRES_CONNECTION")) {
    return new Error(`Cannot reach Postgres at ${adminUrl.host}. Start it with \`bun run db:up\`.`);
  }
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Postgres refused the operation: ${redactPassword(message, adminUrl)}`);
}

/** Opens one session on the admin database; its locks end when it is disposed. */
function openAdmin(adminUrl: URL): DatabaseAdmin & AsyncDisposable {
  const sql = new SQL(adminUrl.href, { max: 1, connectionTimeout: 10 });
  const execute = async (statement: string, values: readonly string[] = []): Promise<unknown[]> => {
    try {
      return [...(await sql.unsafe<unknown[]>(statement, [...values]))];
    } catch (error) {
      throw explainFailure(error, adminUrl);
    }
  };
  return {
    async lock(name) {
      await execute("select pg_advisory_lock(hashtextextended($1, 0))", [name]);
    },
    async tryLock(name) {
      const rows = await execute("select 1 where pg_try_advisory_lock(hashtextextended($1, 0))", [
        name,
      ]);
      return rows.length > 0;
    },
    async unlock(name) {
      await execute("select pg_advisory_unlock(hashtextextended($1, 0))", [name]);
    },
    async list(prefix) {
      const rows = await execute("select datname from pg_database where starts_with(datname, $1)", [
        prefix,
      ]);
      return rows.flatMap((row) =>
        typeof row === "object" && row !== null && "datname" in row ? [String(row.datname)] : [],
      );
    },
    async create(name, template) {
      const source = template === undefined ? "" : ` template "${template}"`;
      await execute(`create database "${name}"${source}`);
    },
    async rename(from, to) {
      await execute(`alter database "${from}" rename to "${to}"`);
    },
    async drop(name) {
      assertDroppable(name);
      await execute(`drop database if exists "${name}" with (force)`);
    },
    async [Symbol.asyncDispose]() {
      await sql.close({ timeout: 0 });
    },
  };
}

async function migrateDatabase(adminUrl: URL, name: string): Promise<void> {
  const migration = Bun.spawn(
    [process.execPath, "run", "prisma", "migrate", "deploy", "--config", "prisma.config.ts"],
    {
      cwd: databaseDirectory,
      env: { ...process.env, DATABASE_URL: urlOfDatabase(adminUrl, name) },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(migration.stdout).text(),
    new Response(migration.stderr).text(),
    migration.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `The migrations failed on the template database:\n${redactPassword(stdout + stderr, adminUrl)}`,
    );
  }
}

/**
 * Calls `run` with the URL of a new database that holds the committed migrations, and drops the
 * database afterwards, even when `run` fails. Each call gets its own database, so tests in parallel
 * workers never share state. Close every client that `run` opens before it returns.
 *
 * It needs the Postgres server of `INTEGRATION_ADMIN_URL`, which `bun run db:up` starts.
 */
export async function withTestDatabase<Result>(
  run: (databaseUrl: string) => Promise<Result>,
): Promise<Result> {
  const adminUrl = readAdminUrl(process.env);
  cloneCount += 1;
  const name = testDatabaseName(runId, `${process.env.BUN_TEST_WORKER_ID ?? "1"}_${cloneCount}`);
  const source = {
    project: shortHash([projectRoot]),
    migrations: await hashMigrations(),
    migrate: (template: string) => migrateDatabase(adminUrl, template),
  };
  await using admin = openAdmin(adminUrl);
  return await withClone(admin, source, name, () => run(urlOfDatabase(adminUrl, name)));
}
