# 0032. Trunk is a shared Module Answer

Status: Accepted (2026-12-29)
Spec: S14, S15, S27 (Correctness spec)
Architecture: [Module contract](../architecture/module-contract.md), [Lifecycle](../architecture/lifecycle.md)

## Context

A team that works on a `develop` trunk needs several Modules to agree on it: `github-ci` for the branches its workflows run on, `renovate` for the branch its pull requests target and `repo-docs` for the contribution guide. Answers are scoped to one Module in the Lockfile, so each Module would ask again and the values could differ. The generated workflows ran on `main` only, and changing them by hand turns a managed file into a permanent merge.

## Decision

**Shared Answers**

- An Answer key that several selected Modules declare with the same type and choices is one shared Answer. The order of the choices does not matter.
- A value given to one Module fills every other Module that declares the key, in `create`, `create --from` and `add`.
- `add` inherits the value the Lockfile records.
- Two different explicit values, a value that differs from the locked one, or declarations that differ in type or choices fail with `INVALID_INPUT`.
- A default applies only when no value is given or locked. It also serves a Module that declares none. Different defaults with no value fail with `INVALID_INPUT` and ask for one.
- The Lockfile format does not change: every Module still records its own copy.

**Trunk**

- `github-ci`, `renovate` and `repo-docs` declare `trunk`, a select of `main` and `develop` that defaults to `main`.
- `github-ci` merges the trunk into the push branches of the CI, CodeQL, workflow lint and label workflows with `mergeYaml`. The merge is a union, so `develop` gives `[main, develop]` and the default changes nothing.
- Scorecard stays on `main`, because it reads the default branch.
- `renovate` sets `baseBranchPatterns` to the trunk.
- `mergeYaml` does not fold long lines or pad flow collections, so a merge changes only the lines it touches.

## Consequences

- One `--answer github-ci.trunk=develop` configures every Module that knows the trunk, now or added later.
- An Answer key is a name shared by all Modules of a selection. Two unrelated Modules that use one key with different meanings cannot be selected together when their declarations differ, and share a value when they do not. Authors should pick specific keys.
- A Project cannot change its trunk with `add`. It is fixed at `create`.
- `update` does not share Answers. A Module that gains a shared Answer in a new version starts from its default, even when another Module has a different locked value.
- With the default, `renovate.json` names `main` explicitly. A repository whose default branch has another name must edit it.

## Alternatives considered

- A Project-level setting in the Lockfile: it needs a new Lockfile version and a second kind of question next to Answers.
- One owner Module that exposes the trunk to the others: `github-ci`, `renovate` and `repo-docs` would then depend on a Module nobody selects for its own sake.
- Separate Answers per Module: the user repeats the value and the Modules can disagree.
- Two guarded copies of each workflow: guards test Capabilities, not Answers, and the copies would drift.
- A free text branch name: any value would then need validation in YAML, JSON and Markdown, and the two names cover the supported branch models.
