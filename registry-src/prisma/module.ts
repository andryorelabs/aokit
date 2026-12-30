import { defineModule } from "@aokit/module";

export default defineModule({
  name: "prisma",
  version: "1.1.0",
  description: "Prisma ORM with a PostgreSQL schema, client and migrations.",
  provides: [
    { capability: "orm", cardinality: { max: 1 } },
    { capability: "orm:prisma", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/schema.prisma", to: "prisma/schema.prisma", target: "db", ownership: "seed" },
    {
      from: "files/prisma.config.ts",
      to: "prisma.config.ts",
      target: "db",
      ownership: "managed",
    },
    {
      from: "files/database-core.ts.txt",
      to: "database-core.ts",
      target: "db",
      ownership: "managed",
    },
    { from: "files/database.ts.txt", to: "database.ts", target: "db", ownership: "managed" },
    {
      from: "files/database-types.ts.txt",
      to: "database-types.ts",
      target: "db",
      ownership: "managed",
    },
    { from: "files/client.ts.txt", to: "client.ts", target: "db", ownership: "managed" },
    {
      from: "files/SKILL.md",
      to: ".claude/skills/prisma/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "@prisma/client": { range: "catalog", pinGroup: "prisma" },
      "@prisma/adapter-pg": { range: "catalog", pinGroup: "prisma" },
      pg: { range: "catalog" },
      prisma: { range: "catalog", pinGroup: "prisma" },
      "server-only": { range: "catalog" },
    },
    devDependencies: {
      "@types/pg": { range: "catalog" },
    },
  },
  env: [
    {
      key: "DATABASE_URL",
      scope: "root",
      schema: "z.url()",
      example: "postgresql://postgres:postgres@localhost:5432/app",
    },
    {
      key: "DATABASE_POOL_MAX",
      scope: "root",
      schema: "z.coerce.number().int().positive().default(10)",
      example: "10",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        '\n## prisma\n\nPrisma 7 with the `pg` driver adapter is the ORM. `DATABASE_URL` is the only connection setting, so hosted Postgres works without `postgres-compose`.\n\nCommands:\n\n- `bun run db:migrate`: create and apply a migration locally.\n- `bun run db:generate`: regenerate the client after a schema change. `bun install` also runs it, and it needs no `DATABASE_URL`.\n- `bun run db:deploy`: apply committed migrations.\n\nKey files, in the db Target (`{{target:db}}`):\n\n- `prisma/schema.prisma`: the schema; other Modules add models through the `db.schema` Extension point.\n- `prisma.config.ts`: the Prisma CLI config; reads `DATABASE_URL`.\n- `database.ts`: the shared `prisma` client for Next server code; a client component that imports it fails the build.\n- `database-core.ts`: the same client for jobs and scripts, and `createPrismaClient`. `DATABASE_POOL_MAX` caps its pool, 10 by default.\n- `database-types.ts`: model types and enums that are safe in the browser.\n- `client.ts`: re-exports `createPrismaClient` for existing imports.\n- `generated/`: the generated client, ignored by Git.\n\nUpgrading from 1.0: a `client.ts` you already have is kept, and the clients it builds ignore `DATABASE_POOL_MAX`; to cap them, replace its content with `export { createPrismaClient } from "./database-core";`. If the generated client is committed, run `git rm -r --cached {{target:db}}/generated`. An install without the db Target files, such as a container layer that copies only `package.json`, needs `bun install --ignore-scripts`, then `bun run db:generate` once they are there.\n\nSkills:\n\n- `.claude/skills/prisma/SKILL.md`: how to query, change the schema and run migrations.\n',
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "generated",
      content: "{{target:db}}/generated/",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          postinstall: "bun run db:generate",
          "db:generate": "bun run --cwd {{target:db}} prisma generate --config prisma.config.ts",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "db:migrate": "bun run --cwd {{target:db}} prisma migrate dev --config prisma.config.ts",
          "db:deploy":
            "bun run --cwd {{target:db}} prisma migrate deploy --config prisma.config.ts",
        },
      },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "db:migrate":
            "bun run env:run bun run --cwd {{target:db}} prisma migrate dev --config prisma.config.ts",
          "db:deploy":
            "bun run env:run bun run --cwd {{target:db}} prisma migrate deploy --config prisma.config.ts",
        },
      },
      when: "env:encryption",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"@prisma/client"',
      when: "web:app-router",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"@prisma/adapter-pg"',
      when: "web:app-router",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"pg"',
      when: "web:app-router",
    },
  ],
  extensionPoints: [
    {
      name: "db.schema",
      version: "1.0.0",
      target: "db",
      kind: "region",
      anchor: "schema",
      file: "prisma/schema.prisma",
    },
  ],
});
