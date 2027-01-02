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

### Requirement: AGENTS.md starts with the check command

Source: #AO-4180 S1

#### Scenario: AGENTS.md starts with the check command

- WHEN a Project has a composed `check` THEN the first section is `Before you finish` and names `bun run check`, plus `bun run test` if that script exists
- WHEN neither script exists THEN the section is omitted
- THEN the header has at most 25 content lines

### Requirement: Regions respect the line budget

Source: #AO-4180 S2

#### Scenario: Regions respect the line budget

- WHEN `check:regions` finds a Region over 6 content lines or 700 characters, or with a `Key files` list, THEN it fails and names the Module, the value and the limit
- THEN every Module except `playwright`, `axe`, `prisma`, `next` and `github-ci` passes it

### Requirement: Regions point to installed skills

Source: #AO-4180 S3

#### Scenario: Regions point to installed skills

- WHEN `trigger-dev` or `posthog` is selected THEN its Region names the package-relative skills path and says to read it before writing code

### Requirement: Codex gets the same skills

Source: #AO-4180 S5

#### Scenario: Codex gets the same skills

- WHEN `codex` is selected with a Module that ships a skill THEN `.agents/skills/<name>/SKILL.md` equals `.claude/skills/<name>/SKILL.md`
- WHEN that Module is removed THEN both are removed

### Requirement: agent-setup denies secret reads and trunk pushes

Source: #AO-4180 S6

#### Scenario: agent-setup denies secret reads and trunk pushes

- WHEN `agent-setup` is selected with trunk `develop` THEN settings deny reading `.env` and `.env.*` but not `.env.example`, deny pushes to `develop` and `main`, and keep the owner's settings

### Requirement: agent-hooks formats edits and checks types

Source: #AO-4180 S7

#### Scenario: agent-hooks formats edits and checks types

- WHEN the typecheck fails at the end of a turn THEN the agent is returned to work with the error once
- WHEN `stop_hook_active` is true THEN it may stop

### Requirement: The delete guard has one source

Source: #AO-4180 S8

#### Scenario: The delete guard has one source

- WHEN an agent runs `rm` with a glob, a variable, or a path outside the Project and the temp directory THEN the guard asks, in generated Projects and in aokit

### Requirement: emet scaffolds pipeline config

Source: #AO-4180 S9

#### Scenario: emet scaffolds pipeline config

- WHEN `emet` is selected with a tracker THEN `emet.config.json` has the fields the hosted schema requires and `docs/agents/*` names that tracker
- WHEN it is not selected THEN none of those files exist

### Requirement: Commit and push rules run locally

Source: #AO-4180 S19

#### Scenario: Commit and push rules run locally

- WHEN a developer pushes to the trunk or from a badly named branch THEN the pre-push hook refuses with the reason
- THEN `bun run lint:commits` checks the same range as CI

### Requirement: Docs are indexed

Source: #AO-4180 S20

#### Scenario: Docs are indexed

- WHEN a Markdown file under `docs/` cannot be reached from `docs/README.md` THEN `bun run check` fails and names it

### Requirement: Dependency updates are grouped and capped

Source: #AO-4180 S21

#### Scenario: Dependency updates are grouped and capped

- WHEN `renovate` renders THEN it has a weekly schedule, PR limits, squash automerge without platform automerge, a TypeScript ceiling and one group per selected framework

### Requirement: Root scripts are composed

Source: #AO-4180 S25

#### Scenario: Root scripts are composed

- WHEN the constituent scripts exist THEN `check`, `fix` and `ci:local` are composed from them, including `*:typecheck` and `lint:*` additions
- WHEN no constituent exists THEN the composed script is not written

### Requirement: Comment rules ship with oxc

Source: #AO-4180 S26

#### Scenario: Comment rules ship with oxc

- WHEN a file has a plain `//` comment, a disable without rule names, or an enable with no matching disable THEN `bun run lint` reports it
- WHEN it has a triple-slash reference or a directive with ` -- reason` THEN it does not

### Requirement: bun-test has a coverage gate

Source: #AO-4180 S27

#### Scenario: bun-test has a coverage gate

- WHEN a source file is under 0.8 line or function coverage, or no test imports it without an exemption, THEN `bun run test` fails and names it
- WHEN aokit generated the file THEN the import check ignores it

### Requirement: ADRs are checked

Source: #AO-4180 S28

#### Scenario: ADRs are checked

- WHEN an ADR lacks `Date:`, is misnamed or is missing from the index THEN the `adr-docs` test fails and names the file
- WHEN the Project is fresh THEN the test passes

### Requirement: Simple Projects stay small

Source: #AO-4180 S24

#### Scenario: Simple Projects stay small

- WHEN a Project selects none of `codex`, `agent-setup`, `agent-hooks` and `emet` THEN it gets no file from them
- THEN renders stay deterministic and the curated digest baseline is current

### Requirement: Playwright has CI settings

Source: #AO-4196 S11

#### Scenario: Playwright has CI settings

- WHEN `CI` is set THEN `test.only` fails, there is one retry, a trace is kept on first retry, a screenshot on failure, and an existing server is not reused; WHEN it is not set THEN there are no retries

### Requirement: Browser problems fail tests

Source: #AO-4196 S13

#### Scenario: Browser problems fail tests

- WHEN a page logs a console error, throws, or gets a same-origin response of 400 or more THEN the test fails unless an allowlist entry with a non-empty reason matches

### Requirement: Flaky tests are quarantined with an expiry

Source: #AO-4196 S14

#### Scenario: Flaky tests are quarantined with an expiry

- WHEN a test is tagged `@quarantine:<ticket>:<YYYY-MM-DD>` THEN normal runs skip it, and WHEN the tag is malformed or its date has passed THEN `bun run check` fails and names the test

### Requirement: Accessibility checks cover WCAG 2.2 AA

Source: #AO-4196 S15

#### Scenario: Accessibility checks cover WCAG 2.2 AA

- WHEN a page violates a WCAG 2.2 AA or best-practice rule at any impact THEN the axe helper fails, unless the rule is exempted with a reason

### Requirement: vitest-browser runs component tests in Chromium

Source: #AO-4196 S16

#### Scenario: vitest-browser runs component tests in Chromium

- WHEN it is selected with a React web Target THEN `bun run test:browser` runs `*.browser-test.tsx` files, and WHEN `vitest-react` is also selected THEN resolution fails and explains the conflict

### Requirement: Integration tests get one database per worker

Source: #AO-4196 S17

#### Scenario: Integration tests get one database per worker

- WHEN two workers run at once THEN each uses its own clone of a migrated template database, and both clones are dropped afterwards even if a test fails

### Requirement: CI runs exactly the layers a Project has

Source: #AO-4196 S18

#### Scenario: CI runs exactly the layers a Project has

- WHEN a Project has no `test:e2e` script THEN the E2E job is skipped and `CI passed` succeeds; WHEN an existing layer fails, is cancelled or is skipped THEN `CI passed` fails

### Requirement: Projects without the new test Modules gain no files

Source: #AO-4196 S24

#### Scenario: Projects without the new test Modules gain no files

- WHEN a Project selects neither `vitest-browser` nor `integration-tests` THEN it gets no file from them, and the curated digest baseline is current with no `# pending:` line

### Requirement: lefthook provides the Git hooks

Source: #AO-4206 S1

#### Scenario: lefthook provides the Git hooks

- WHEN `lefthook`, `oxc` and `commitlint` are selected THEN `lefthook.yml` has pre-commit, commit-msg and pre-push jobs and no `.husky/` file exists
- WHEN `husky` or `lint-staged` is also selected THEN resolution fails naming the shared Capability

### Requirement: Husky Projects stay unchanged

Source: #AO-4206 S2

#### Scenario: Husky Projects stay unchanged

- WHEN a Project with `husky`, `lint-staged` and `commitlint` is rendered THEN every file outside `aokit.lock.json` is what it was before `lefthook` existed

### Requirement: lefthook pre-push matches Husky

Source: #AO-4206 S3

#### Scenario: lefthook pre-push matches Husky

- WHEN a push targets the trunk or a badly named branch THEN the hook refuses with the same message as the Husky one
- WHEN it only pushes tags or deletes branches THEN no check runs

### Requirement: Pre-commit touches staged content only

Source: #AO-4206 S4

#### Scenario: Pre-commit touches staged content only

- WHEN a file has staged and unstaged hunks THEN the commit holds only the fixed staged hunks and the unstaged ones remain
- WHEN the hook is interrupted or the patch fails to reapply THEN the original working tree is restored

### Requirement: prepare never breaks an install

Source: #AO-4206 S5

#### Scenario: prepare never breaks an install

- WHEN it runs outside git THEN it exits 0
- WHEN `core.hooksPath` is `.husky/_` THEN it is unset and hooks are installed
- WHEN it is any other value THEN it is kept, a warning is printed and the exit code is 0

### Requirement: tsrs is opt-in and reversible

Source: #AO-4206 S6

#### Scenario: tsrs is opt-in and reversible

- WHEN `tsrs` is selected THEN it is pinned exactly, `typecheck:tsrs` has the Project arguments of `typecheck`, `typecheck` is unchanged and Oxlint uses `tsrs-lint`
- WHEN it is removed THEN Oxlint uses `oxlint-tsgolint` again

### Requirement: Every reference lint rule is accounted for

Source: #AO-4206 S8

#### Scenario: Every reference lint rule is accounted for

- WHEN the reference selection is rendered THEN each reference rule is enabled with equal options or has an accepted entry with a non-empty reason
- WHEN any other rule is missing THEN the test fails naming it

### Requirement: React and Next rule Modules

Source: #AO-4206 S9

#### Scenario: React and Next rule Modules

- WHEN `oxlint-react` is selected with a React base THEN a conditional hook and an image without alt text are reported
- WHEN `oxlint-next` is selected without `web:app-router` THEN resolution fails naming it

### Requirement: Strict rules run with types

Source: #AO-4206 S10

#### Scenario: Strict rules run with types

- WHEN `oxlint-strict` is selected and code violates a unicorn rule that reads types THEN Oxlint reports it under `unicorn-js/`

### Requirement: Parity of lint findings can be checked

Source: #AO-4206 S11

#### Scenario: Parity of lint findings can be checked

- WHEN `parity:lint` finds a difference that `parity/accepted.json` does not explain THEN it exits non-zero with file, line and rule
- WHEN an accepted entry has a blank reason or no longer matches THEN it fails
- THEN `bun run check` never runs it

### Requirement: The curated strict Next Project passes its own rules

Source: #AO-4206 S12

#### Scenario: The curated strict Next Project passes its own rules

- WHEN the curated Project with `next`, `oxc`, `knip`, `lefthook`, `commitlint`, `tsrs` and the three rule Modules is installed THEN `bun run check` and `bun run typecheck:tsrs` pass
