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
