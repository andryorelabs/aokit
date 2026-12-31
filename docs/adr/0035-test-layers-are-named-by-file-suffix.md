# 0035. Test layers are named by file suffix

Status: Accepted (2026-12-31)
Spec: S23 (Agent base spec), S23 (Test layers spec)
Architecture: [Module catalog](../architecture/module-catalog.md)

## Context

A generated Project can hold unit, DOM, browser, integration and end-to-end tests. Each layer needs its own runner and environment, and each runner must pick up only its own files. An agent that adds a test has to know from the name where it runs.

## Decision

| Suffix                  | Layer                               |
| ----------------------- | ----------------------------------- |
| `*.e2e.ts`              | End to end, with Playwright         |
| `*.browser-test.tsx`    | Component, with Vitest browser mode |
| `*.dom-test.tsx`        | Component, with a DOM environment   |
| `*.integration.test.ts` | Integration, with Bun and Postgres  |

A Module that adds a test layer uses its suffix and configures its runner to match it.

## Consequences

- The file name says which command runs a test and what it needs.
- A plain unit test run has to leave out the integration suffix, which ends in `.test.ts`.
- A new layer needs a suffix that no other runner matches, recorded here.

## Alternatives considered

- One directory per layer: it separates a test from the code it covers, and the `monorepo` Layout would repeat the tree in every package.
- One runner for every layer: no runner covers browser, database and end-to-end tests equally well.
