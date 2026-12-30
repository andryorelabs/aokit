# 0031. Capability guards and Answers in Op values

Status: Accepted (2026-12-29)
Spec: S1, S2, S27 (Correctness spec)
Architecture: [Module contract](../architecture/module-contract.md), [Engine](../architecture/engine.md)

## Context

A Module often has to contribute something different depending on what else is selected: another `env.ts` for Next than for Vite, a test only for the selected runner, a dependency only some bases need. Without a way to say so, a Module ships the wrong variant to some Projects or splits into one Module per combination. [ADR 0002](0002-extension-points-and-declarative-ops.md) rejects conditionals inside templates, so the condition has to live in the manifest, stay declarative and not make resolution depend on its own result.

Op values had a second gap. File content gets `{{answer}}` from the Module's Answers, but Op values only got `{{target:name}}`, so an Answer such as the trunk branch could not reach a merged JSON or YAML file.

## Decision

**Capability guards**

- `when` and `unless` are optional on every `files` entry, every Op and every dependency entry. Each takes one Capability or a non-empty array, and parsing normalizes to an array.
- An entry is active when all of its `when` Capabilities are provided and none of its `unless` Capabilities are. "Provided" is the union of `provides` over all selected Modules, the entry's own Module included. Matching is exact: `test-runner` does not match `test-runner:vitest`.
- There is no "any of". Two entries with the same `from` express it.
- The Engine drops inactive entries once, at the start of the Plan build, before Target writers, collision and override checks, Ops and dependencies. Two active entries for one path still collide.
- `provides`, `requires`, `conflicts`, `extensionPoints`, `answers`, `env` and `override` cannot be guarded.
- Guards are the only conditional mechanism of the manifest.

**Overrides**

- A file override whose own file entry is guarded out is inert: the other Module's file is rendered, with no error.
- An Op override is not affected by guards: it suppresses the other Module's Op even when its own replacement is guarded out.

**Answers in Op values**

- Every string value in an Op gets `{{answer}}` from the declaring Module's own Answers, after `{{target:name}}`. Object keys are not substituted and unknown names stay literal.

**Compatibility**

- An entry without guards gains no field when parsed, so existing integrity hashes do not change.
- `schemaVersion` stays 1. A CLI that predates guards rejects the unknown fields, so the next Release must raise `minCliVersion` (through `officialMinCliVersion`) to the first CLI that reads them.

## Consequences

- One Module can cover several bases, and the variants are visible in its manifest.
- Adding or removing a Module can change what an unrelated Module renders, because the set of provided Capabilities changes.
- An Op override with a guarded replacement can leave neither Op in the Project. The author has to guard with that in mind.
- An Answer whose name appears as `{{name}}` in an Op value is now substituted. No first-party Module relied on the literal text: the curated digests did not change.
- The curated digest baseline accepts a first line `# pending: <reason>`, which skips only the comparison with the committed digests. A spec that changes rendered output sets it in its first ticket and removes it by regenerating the file in its last, so parallel tickets do not conflict on the digests. The determinism tests keep running. While the marker is set, an unintended change in a curated set is not caught by this test.

## Alternatives considered

- Conditionals in templates: rejected in [ADR 0002](0002-extension-points-and-declarative-ops.md).
- One Module per combination: the number of Modules grows with every base, and the user has to choose between them.
- "Any of" and version-range guards: more syntax for cases that two entries already cover.
- Guards on `provides`, `requires`, `conflicts` or `extensionPoints`: resolution would depend on its own result.
- An Op override that stops suppressing when its replacement is guarded out: the overridden Op would return because of an unrelated selection.
- `schemaVersion` 2: every existing manifest would need a new version for an optional field.
