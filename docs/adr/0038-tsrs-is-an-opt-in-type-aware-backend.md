# 0038. tsrs is an opt-in type-aware backend

Status: Accepted (2027-01-02)
Spec: S6 (Git hooks spec)
Architecture: [Module catalog: quality and tooling](../architecture/module-catalog.md#quality-and-tooling); standard: [TypeScript](../standards/typescript.md)

## Context

`tsrs` is a Rust port of the TypeScript 7 compiler, and Oxlint uses its `tsrs-lint` binary instead of `oxlint-tsgolint` whenever it is installed. It is faster, but it is a second implementation of the type checker, so its findings can differ from the ones of TypeScript.

## Decision

The `tsrs` Module is opt-in and never part of a default selection. It pins `tsrs` exactly in the `oxc` pin group and adds `typecheck:tsrs` with the same Project arguments as `typecheck`, which stays on `typescript7`. `oxlint-tsgolint` stays installed, so removing the Module restores the previous backend.

## Consequences

- Installing the Module changes the type-aware backend of Oxlint, not only the new script.
- Rollback is one `aokit remove tsrs`.
- Findings can differ between backends: an earlier tsrs build reported 59 more `typescript/no-deprecated` findings than tsgolint 7.0.2009 in the reference app. This is a historical record, not a measurement of the pinned version.
- `typecheck:tsrs` is outside the composed `check` ([ADR 0036](0036-root-scripts-are-composed-from-module-scripts.md)).

## Alternatives considered

- **tsrs as the default typecheck**: rejected until it has run on real generated code.
- **Removing `oxlint-tsgolint` when `tsrs` is selected**: rejected because rollback would need a second change.
