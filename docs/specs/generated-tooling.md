### Requirement: oxc provides lint and format scripts

Source: #AO-4154 S4

#### Scenario: oxc provides lint and format scripts

- WHEN `oxc` renders THEN `lint`, `lint:fix`, `format:check` and `format:write` exist, `format` does not, and `lint` has `--deny-warnings`
- WHEN `lint-staged` is added THEN its command calls `format:write`

### Requirement: Test runner Capabilities are enforced

Source: #AO-4154 S11

#### Scenario: Test runner Capabilities are enforced

- WHEN `msw` is selected with `bun-test` THEN resolution fails naming `test-runner:vitest`
- WHEN with `vitest` THEN it resolves

### Requirement: Trunk Answer drives CI and Renovate

Source: #AO-4154 S15

#### Scenario: Trunk Answer drives CI and Renovate

- WHEN `develop` THEN the four workflows run on `main` and `develop`, and Renovate targets `develop`
- WHEN default THEN workflows are unchanged

### Requirement: Web bases install both TypeScript packages

Source: #AO-4154 S16

#### Scenario: Web bases install both TypeScript packages

- WHEN a web base or `wxt` renders THEN both packages are declared, `typecheck` uses the `typescript7` path, and the version test exists for the selected runner only

### Requirement: Playwright port follows the web base

Source: #AO-4154 S18

#### Scenario: Playwright port follows the web base

- WHEN rendered with Next, Vite or Astro THEN the base URL uses 3000, 5173 or 4321

### Requirement: Astro files are typechecked

Source: #AO-4154 S19

#### Scenario: Astro files are typechecked

- WHEN an `.astro` file has a wrong prop type THEN `bun run typecheck` fails

### Requirement: Real build uses the dual TypeScript setup

Source: #AO-4154 S20

#### Scenario: Real build uses the dual TypeScript setup

- WHEN a Project has `typescript7` THEN the real build uses it, and it also runs the Project's own `typecheck` script

### Requirement: Repository docs describe what ships

Source: #AO-4154 S23

#### Scenario: Repository docs describe what ships

- WHEN rendered with trunk `develop` THEN CONTRIBUTING names `develop`, and the description lists only shipped files

### Requirement: Release skills work in a fresh Project

Source: #AO-4154 S24

#### Scenario: Release skills work in a fresh Project

- WHEN rendered THEN `CHANGELOG.md` exists with `[Unreleased]` and no step requires a missing script

### Requirement: Env scripts run through env:run

Scripts that need env go through `env:run` when `env:encryption` is selected.

Source: #AO-4168 S5

#### Scenario: Env scripts run through env:run

- WHEN dotenvx, next, prisma and trigger-dev are selected THEN `dev`, `build`, `start`, `db:migrate`, `db:deploy`, `jobs:dev` and `jobs:deploy` call `env:run`
- WHEN dotenvx and coolify are selected THEN `deploy:coolify` calls `env:run`
- WHEN dotenvx is absent THEN none does
- WHEN a value in `.env` is encrypted THEN the wrapped command sees it decrypted
- WHEN an env file is missing THEN the command still runs.

### Requirement: Local Postgres is pinned and private

Local Postgres is pinned and private.

Source: #AO-4168 S6

#### Scenario: Local Postgres is pinned and private

- WHEN postgres-compose renders THEN the image is `postgres:17-alpine@sha256:<digest>`, the port binds to `127.0.0.1`, and `db:up` (`docker compose up -d --wait postgres`) and `db:down` exist.

### Requirement: Trigger.dev retries and works with Prisma

[Trigger.dev](http://Trigger.dev) has retries and works with Prisma when it is selected.

Source: #AO-4168 S13

#### Scenario: Trigger.dev retries and works with Prisma

- WHEN trigger-dev renders without prisma THEN the config has `runtime`, 3 attempts with backoff and an empty `buildExtensions`
- WHEN with prisma THEN `prismaExtension({ mode: "modern" })` is registered and `src/trigger/init.ts` disconnects Prisma on wait through a specifier valid on both Layouts
- WHEN with dotenvx THEN the CLI receives an empty env file.

### Requirement: CI builds the full Next stack

CI builds the full stack.

Source: #AO-4168 S18

#### Scenario: CI builds the full Next stack

- WHEN the real-build workflow runs THEN `next-stack` installs, generates, builds and typechecks on both Layouts, and its digests are in the baseline.
