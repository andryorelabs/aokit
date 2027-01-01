import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { Client } from "pg";

import { checkDrift } from "./drift-check";

const databaseDirectory = join(import.meta.dirname, "..");

function diff(from: readonly string[], shadowDatabaseUrl?: string): number {
  const command = ["run", "prisma", "migrate", "diff", ...from];
  const target = ["--to-schema", "prisma/schema.prisma", "--config", "prisma.config.ts"];
  const shadow = shadowDatabaseUrl === undefined ? {} : { SHADOW_DATABASE_URL: shadowDatabaseUrl };
  const { status } = spawnSync(process.execPath, [...command, ...target, "--exit-code"], {
    cwd: databaseDirectory,
    stdio: "inherit",
    env: { ...process.env, ...shadow },
  });
  return status ?? 1;
}

async function connect(databaseUrl: string): Promise<Client> {
  const client = new Client({ connectionString: databaseUrl });
  try {
    await client.connect();
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown error";
    throw new Error(
      `Cannot connect to the database of DATABASE_URL (${code}). Start Postgres, or set SHADOW_DATABASE_URL to an empty database.`,
      { cause: error },
    );
  }
  return client;
}

async function withTemporaryDatabase(run: (databaseUrl: string) => number): Promise<number> {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!URL.canParse(databaseUrl)) throw new Error("DATABASE_URL is not a valid Postgres URL.");
  const url = new URL(databaseUrl);
  const client = await connect(url.href);
  const name = `aokit_drift_${randomUUID().replaceAll("-", "")}`;
  url.pathname = `/${name}`;
  try {
    await client.query(`create database "${name}"`);
    try {
      return run(url.href);
    } finally {
      await client.query(`drop database "${name}" with (force)`);
    }
  } finally {
    await client.end();
  }
}

try {
  process.exitCode = await checkDrift(
    {
      hasMigrations: () =>
        existsSync(join(databaseDirectory, "prisma/migrations/migration_lock.toml")),
      diff,
      withTemporaryDatabase,
      report: (message) => {
        console.error(message);
      },
    },
    process.env.SHADOW_DATABASE_URL,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
