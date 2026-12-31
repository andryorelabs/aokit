# 0036. `check`, `fix` and `ci:local` are composed from Module scripts

Status: Accepted (2026-12-31)
Spec: S24, S25 (Agent base spec)
Architecture: [Engine](../architecture/engine.md)

## Context

Each Module adds its own package scripts, and no Module knows which others are selected. An agent, a developer and CI need one command that covers all the checks of a Project, and it must not depend on the order in which the Modules were added.

## Decision

The engine reads the root `package.json` after all Ops and workspace wiring, and writes these scripts under the owner `aokit`:

- `check`: `typecheck`, every `*:typecheck`, `lint`, every `lint:*` except `lint:fix`, `lint:docs` and `lint:commits`, `format:check`, `knip`. Groups keep that order, and names within a group sort by codepoint.
- `fix`: `format:write`, then `lint:fix`.
- `ci:local`: `bun install --frozen-lockfile`, `check`, `lint:docs`, `test`, `lint:commits`.

Only existing scripts are included, and a script with no part is not written. `ci:local` is written only when `check` or `test` exists.

The three names are reserved. A Module that writes one fails with a typed error that names the Module and the script. An owner's edited value follows the normal merge rules.

## Consequences

- A Module adds a project check by contributing a `lint:<name>` script, with no other wiring.
- `add` and `remove` recompute the three scripts.
- A script outside these patterns, such as `test:e2e`, is not part of `check`.
- Composition lives in the engine, so changing a rule needs a CLI release.

## Alternatives considered

- An Extension point that each Module appends to: the order would follow the selection, and every Module would have to opt in.
- A script runner that discovers scripts when it runs: the command in `package.json` would not say what it does.
- One hand-written `check` per web base Module: it cannot include what other Modules add.
