---
name: trigger-dev
description: Add and run Trigger.dev background tasks. Use when adding a task, scheduling work, or wiring the dev and deploy commands.
---

# Working with Trigger.dev

1. Tasks live in `src/trigger/` of the jobs Target; `trigger.config.ts` points at that directory through `dirs`.
2. Add a task with `task({ id, run })` from `@trigger.dev/sdk` and export it. Task ids are unique per project.
3. Set `TRIGGER_SECRET_KEY` in `.env` (the dev key from the Trigger.dev dashboard) and `TRIGGER_PROJECT_REF` to your project ref; aokit never generates secrets.
4. Run `bun run jobs:dev` to connect a local worker, and `bun run jobs:deploy` to publish tasks.
5. Trigger a task from application code with `tasks.trigger("hello-world", payload)`, using a type-only import of the task for a typed payload.
6. Keep tasks idempotent; Trigger.dev retries failed runs, 3 attempts by default with exponential backoff from 1 to 30 seconds. Change `retries.default` in `trigger.config.ts`, or set `retry` on one task.
7. Add a build extension to the `buildExtensions` array in `trigger.config.ts`.

## With dotenvx

`jobs:dev` and `jobs:deploy` load the env files through `env:run` and pass the empty `.env.trigger-empty` to the CLI, so it does not read encrypted values itself. Keep that file empty.

## With Prisma

- `prismaExtension({ mode: "modern" })` is registered, and `src/trigger/init.ts` disconnects Prisma while a run waits. Import `prisma` in a task from the same module as `init.ts` does.
- Set a small `DATABASE_POOL_MAX`, such as 2, in the Trigger.dev environment variables. Every run is its own process with its own pool, so the default of 10 can exhaust Postgres.
- Set `DATABASE_URL` in the Trigger.dev environment variables too.
