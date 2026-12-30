---
name: prisma
description: Query the database, change its schema, run migrations and regenerate the Prisma client. Use when reading or writing data, adding a model, changing a field or wiring a Module that stores data.
---

# Working with Prisma

## Which file to import

All of them are in the db Target:

- `database.ts`: `prisma`, the shared client, for Next server code. It imports `server-only`, so a client component that imports it fails the build. Outside Next (jobs, scripts, tests, a Bun API) that import throws; use `database-core.ts` there.
- `database-core.ts`: the same `prisma` with no import condition, and `createPrismaClient(connectionString, { max })` for a second connection.
- `database-types.ts`: model types and enums that are safe in the browser.
- `client.ts`: kept for code that already imports `createPrismaClient` from it. Import `database-core.ts` in new code.

Do not construct a `PrismaClient` elsewhere: every client opens its own pool.

## Environment

- `DATABASE_URL`: the only connection setting. `prisma.config.ts` and `database-core.ts` read it.
- `DATABASE_POOL_MAX`: the most connections one client opens, 10 by default. Each process has its own pool, so keep processes times this value under the connection limit of the database.

## Steps

1. The schema is `prisma/schema.prisma` in the db Target. Other Modules add their models inside their own `// aokit:begin <module>:schema` Region; keep your models outside those Regions.
2. After editing the schema, run `bun run db:migrate` locally, then `bun run db:generate`. Commit the new directory in `prisma/migrations`.
3. `bun install` generates the client and needs no `DATABASE_URL`. The output, `generated/`, is ignored by Git; never edit it.
4. Deploy migrations with `bun run db:deploy`; never run `migrate dev` against a shared database.
5. Keep `prisma`, `@prisma/client` and `@prisma/adapter-pg` on the same version; they are a Toolchain pin group and move together.
